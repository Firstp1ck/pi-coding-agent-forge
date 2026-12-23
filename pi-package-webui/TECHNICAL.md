# Technical reference: Pi Web UI

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Workspace selection before the first prompt

On an empty conversation, Open workspace selects a folder without starting Pi. The first nonempty prompt creates the session in that folder. Leaving typed text saves a browser Draft with its selected folder, including across reloads. A blank conversation keeps its folder when you refresh the same browser tab. It appears in the sidebar's top list only once you save text by leaving or refreshing the conversation. Pinned folders and folder creation work before any terminal exists. Existing-session, split and restore actions keep their current behavior.

Before the first message, the footer shows the Git footer chips for the draft: the folder (or **No Project**, which opens the folder picker), its Git branch and changes, the model, and the effort. Clicking **no repo** asks for confirmation, starts the draft's thread in that folder without sending your typed text, and then opens Git repository setup, because setup runs inside a live session. Optional features whose packages are registered with Pi show as **Enabled** on a draft: they load when the first message starts the thread. Tool access for tool-managed features can be changed only after the thread starts.


## Starting threads

Choose **New thread** to start a draft in the current folder, a pinned folder, or one of up to 12 recent folders. Use **Browse…** to find another folder or **No project** to leave the folder unset. On an empty draft, **Workspace** opens the same choices and changes only that draft. Pi starts the thread when you send the first nonempty prompt. **Branch worktree…** starts a thread immediately.

In a Pi project thread, **New session** and `/new` open a fresh conversation in a separate thread using the same project folder, including Git worktrees. The source thread keeps its running terminal, transcript, unsent text, pin, and placement unchanged, and the new thread starts unpinned at the top of the sidebar. Only the browser that started the new thread switches to it, and only while it is still viewing that source thread. In a **No Project** thread, both actions always open a separate thread with its own new folder, including with **OMP**. In an **OMP** project thread, or in a project-thread new-session request that explicitly specifies a parent session for that operation, Web UI keeps replacing the active thread in place.

New threads default to `Thread N`. Older `Terminal N` titles appear as `Thread N` without changing the saved title.
## Compact desktop preview

The desktop chooser appears until you select a screenshot, even if you previously set a layout in Settings. Select either preview to save your choice. You can select the layout you already use. Closing the chooser or pressing Escape keeps your current layout and defers the decision until your next desktop visit. Phone and tablet views have their own settings.

To switch from Classic, choose **Controls → Interface → Desktop layout → Compact preview**. To switch back, choose **Settings → Appearance → Desktop layout → Classic**.

In Compact, **Session navigation** can sit in a left **Sidebar** or a **Top bar** above the conversation, and the Settings gear stays visible in both modes (when navigation is collapsed, open **All tools** with `Ctrl/Cmd+K` and choose **Settings**). Layout-specific controls appear only in the layout where they take effect: Classic thread and Control Deck placement stay in Classic, while **Session navigation** and **When sending while busy** appear in Compact **Settings → Appearance** (stored choices for the other layout are preserved). **All tools** supports up to twenty pins, saved with the layout choice in this browser. Settings and inspectors reuse your existing controls and their original scopes. Settings groups Appearance, Models and resources, Features, Accounts, Voice, Connection, System, and Help. Search shows each result’s scope and why a control is unavailable. Selecting a control or state-changing action from search reveals and focuses it without applying changes; read-first Setup and guidance dialogs open directly and return focus to their card when closed. Browser Back and Forward restore the Settings category or search result without reopening a setup dialog. If you open a dialog inside Settings, `Esc` closes that dialog first. Use **Clear** to clear a search without closing Settings. Models and resources includes WebUI defaults, Sampling, Codex speed, **Agent models**, Guided Git Setup, Runtime settings, and Summary Setup; Appearance includes **When sending while busy**, Git-footer Visibility, saved tool-output expansion, and Control visibility (filtered to controls active in Compact); System includes **Output mode (Experimental)**, Workflow Permission Setup, Safety Guard Setup, and project runner configuration. On a draft before a session starts, **Runtime settings** opens with live-session controls disabled so browser and global settings can still be saved, **Accounts** sign-in/logout stay available, **Voice** explains that a session is required before loading Piper voices, and **Connection** distinguishes whether Remote WebUI needs to be enabled in **Features** or is waiting for an active session. **All tools → Model shortcuts** opens the scoped model picker; **Use advanced model shortcuts** or **Use simple model shortcuts** changes its layout while retaining saved ordering. The footer Model chip opens your saved scoped picker and restores keyboard focus when you close it.

A split uses the desktop layout of the window that opened it. In Compact, each pane has its own draft, **More** menu and **Overview**. The right pane starts with Overview closed and leaves the main pane’s saved preference alone. Use **×** in the right header to close the split and keep the thread in the session list.

The footer **Model** chip opens the saved scoped picker directly when a scope is saved. Without one it opens the full model catalog instead (see [Scoped models](#scoped-models)). The scoped picker keeps its simple or provider-grouped layout, ordering, keyboard selection and Escape focus return. **All tools → /model** opens the complete model catalog, grouped alphabetically by provider. Within each provider, explicit release dates sort newest first; models without dates follow in alphabetical order by name. The current model stays marked within its group. Search retains matching provider groups. Your saved scoped-model ordering is unchanged. Footer model and effort controls show and update only the active thread’s effective values; changing them in one thread does not affect other open threads or saved defaults. Selecting a model applies it once and does not restart an in-progress response. Selecting effort while running or compacting saves it for the next prompt; the footer distinguishes current and pending effort. **Controls → WebUI defaults** (and **Settings → Models and resources** in compact layout) configures the WebUI default model, default thinking effort, and default thinking output visibility stored in `~/.pi/webui/settings.json`. Changing WebUI defaults applies to newly created threads and `/new` sessions (and updates thinking output visibility immediately) without changing already open threads; choosing **Use Pi default** falls back to Pi’s own settings. Pi’s separate TUI `Hide thinking block` preference lives under **Runtime settings → Native TUI advanced** and does not override WebUI transcript visibility. Picking a light or dark theme from the Theme selector also aligns **Theme mode** with that theme’s scheme so your choice persists across reloads. Explicit `--model`, `--provider`, or `--thinking` CLI flags passed to `pi-webui` take precedence over persisted WebUI defaults. Global and exact-model resource defaults remain in Setup.

**Overview** opens a floating card at the top right. Select any section heading to collapse or expand it. Short windows can show two columns or scroll. The browser remembers whether the card is open. Closing it leaves work running.

- **Workspace** works before the first message. Select **Folder** to choose a workspace, **Branch** to switch branches or open a worktree, or **Changes** to open the same diff as the footer. In a running session, the path below the thread title opens the file browser.
- **Commit and Push** opens Guided Git. In a draft it starts a thread and keeps your prompt unsent. Review the files and commit message, then decide whether to push. After a normal push, **Create PR** opens a separate review on branches other than main, master and the known remote default. Outside a Git repository, **Initialize and publish repository** opens the guided setup.
- **Model** uses the footer’s model and reasoning choices. **Provider limits** follows your selection and shows available usage windows, reset times and the source. Refresh checks the selected provider. Account data can be unavailable or unsupported. The context window is the model’s capacity. Actual context use appears once the session reports it.
- **Work** keeps Runner, Agents and Queue visible in drafts. Open their details once a session starts.

The bars in **Provider limits**, **Codex usage** and **Claude usage** show the share of your allowance used. The vertical line shows how much of the window has elapsed. With two hours left in a five-hour window, the line sits at 60%. Hover over the bar or focus it with Tab to see the two percentages, the reset countdown and local reset time. Usage within five percentage points of the line is **On pace**. Higher usage is **Ahead of pace** and lower usage is **Under pace**.

Web UI recalculates the position every 30 seconds and rounds it to the nearest percent. At 100% usage, the tooltip shows **Limit reached**. Once the reset time passes, it shows **Window ended** until a new report arrives. If the provider omits the window length or reset time, the bar appears without a line.

When you connect through localhost, **Open in** opens the selected folder on the server machine, even in a draft. The arrow opens a menu over the card without moving the rows below it. It lists installed commands that the server can find on its search path (`PATH`). Supported choices include Zed (`zed` or `zeditor`), VS Code, VSCodium, Cursor, Sublime Text, Kate, Windsurf and the system file manager (**Files**). With one choice, the button opens it directly. The browser remembers your last successful choice. If an app is missing, check the server’s search path and reopen Overview. Remote connections hide the launcher.

Hover over a control or focus it with the keyboard to see its hint. Press Escape to dismiss the hint.

Dropdowns use the app’s theme. Browsers supporting customizable native selects also theme the expanded list; other browsers retain their native picker.

The compact composer has one submission button. **More** opens a single-row floating tray beside its trigger without shifting the prompt, transcript or Send button. Session actions and runners appear before setup and publishing by default. Your saved order takes precedence. In a narrow window, scroll the row to reach its remaining actions. Optional release workflows are also available under **Project → Release**. Common options opens beside its own trigger. During a run it says **Steer run** or **Queue message**, matching the **During this run** choice and Enter. Steering supplies guidance during the run; it does not promise immediate interruption. Abort is a separate control. Classic and the independent phone/tablet modes retain their existing controls.

**Attention** in the lower-left rail shows waiting decisions separately from running sessions and work finished since it was last viewed. Opening the inbox does not mark finished output as read. Selecting an item opens its originating session, and pending decisions replay through the existing session connection. The urgent count includes only decisions. Metadata can identify a session and decision count before the full prompt is available.

Tools and Skills Setup keep Session, Global, and exact Model defaults separate. Changing the model in Setup does not change the session’s active model. An explicit empty selection differs from inheriting defaults. Disabled companions retain their existing Setup actions. Voice selection may download a voice. It saves the shared Pi voice configuration for future sessions and applies it to the active audio session. Opening Voice alone does not start the microphone. Provider login opens terminal sign-in guidance, while logout retains its confirmation. Restart, stop, and updates remain under System with their access restrictions. Restart and stop retain confirmation; selecting an update scope starts it immediately.

Open **Inspector** in the conversation header, then choose the **Project** or **Activity** tab at the top of the right panel. Its header is also the section picker, so every section is reachable without scrolling a row of tabs. Activity groups its sections by Work, Conversations, and Usage & diagnostics. Keyboard selection follows your platform’s standard select control. Files retain separate unsaved buffers per session; changing views does not save them or stop app runners. Agent output and conversation viewers remain read-only; stopping a run requires its explicit cancel action. The composer queue and Activity Queues operate on the same session queue, including edits, reordering, and removal. Provider usage remains account-wide.

In **Queues**, pending messages appear first. **Prompt lists** opens automatically when the queue empties or you load a list. Use the folder icon to load a saved list. In **Agents**, the status and live runs appear above **Panel options** and **Agent models**. Expand **Panel options** to change how agents open, turn on **Auto-Clear**, or clear finished runs.

In the usage dashboard, **Prompt/context** shows the estimate and calibration status together. Expand **Calibration** to calibrate from your current session or start a probe. A probe asks for confirmation before sending a model request that may incur charges.

The browser remembers your answer separately from your layout for the server address you opened. Changing the layout in Settings leaves your answer intact. Clearing site data or using a different browser, host or port can bring the chooser back. If saving fails, allow site storage and try again.

Until you choose, the Web UI uses your saved layout. Without a saved layout, a recognized fresh installation defaults to Compact. Earlier installations, older servers, custom settings locations and unknown installation histories default to Classic. Invalid or unreadable browser preferences fall back to Classic. You can change your layout without deleting Web UI settings.

To recover from a layout problem, add `?shell=classic` to the address, or `&shell=classic` when it already has a query. This forces Classic without deleting the saved preference. Remove that parameter to use your choice again. Switching layouts preserves the saved Classic arrangement; phone and tablet preview choices remain independent.

The compact layout is verified in Linux Chromium, including keyboard navigation and genuine 200% browser zoom. Physical mobile keyboards and IME, other browser engines, Windows/macOS devices, and live installed-companion combinations remain unverified.

### Session sidebar organization

Drag the compact sidebar’s right edge to resize it. Your width is saved in this browser. Focus the edge and use Left/Right arrows to adjust it, Shift for larger steps, or Home/End for the limits. Double-click the edge to reset its width; Escape cancels an active drag. Narrow windows temporarily limit the width to keep the conversation usable.

The compact left sidebar starts with one unlabeled list of threads waiting for input, idle, completed and failed threads, blank terminals, and drafts. It keeps your folder groups. **Working** and **Settled** stay anchored at the bottom with their counts. The top list takes the remaining height, and each expanded bottom section scrolls on its own, so both toggles stay reachable. A thread waiting for input moves to the top list even when it also runs agents, app runners, or workflows, and returns when the input is answered or the work ends. Both legacy mobile navigation and Mobile Experience v2 **Sessions** show the same sections and shared choices.

A closed conversation shows a **Saved** label. It has no running Pi process until you open it. An open terminal never shows that label.

**Attention** in the lower-left rail is separate from this list. It still collects pending decisions across threads.

#### Thread actions

Right-click a thread, long-press it on a touch screen, focus it and press the Menu key or `Shift+F10`. Opening the menu never selects or starts the thread. A long press is cancelled when you scroll or drag. Use the arrow keys, Home and End to move through the menu, and Escape or Tab to close it. Focus returns to the thread, or to the section that now holds it.

The menu shows only actions that apply to that thread:

| Action | What it does |
| --- | --- |
| **Open thread** / **Resume thread** | Shows the thread. A closed one starts Pi in its saved folder and keeps its latest placement and pin. An unknown saved thread defaults to **Settled**. |
| **Pin** / **Unpin** | Pinned threads appear first, newest pin first, with a pin marker. Pinning a saved conversation does not start Pi. Unpin reveals the underlying placement. |
| **Rename…** | Opens the title editor. See [Rename a thread](#rename-a-thread). |
| **Settle** / **Unsettle** | Moves an idle thread to **Settled** or back to the top list. **Unsettle** on a closed **Saved** thread moves it to the top immediately without starting Pi and keeps any pin. **Settle** moves an idle thread to **Settled** and clears its pin in one step. Settle is unavailable during work or pending input. |
| **Stop run** | Stops the current run and keeps the terminal open. |
| **Close terminal** | Stops Pi, moves surviving history to **Settled**, and clears its pin. After closing a single idle thread, **Undo** reopens it with its previous placement and pin only if the conversation, active workspace, and sidebar state have not changed since close. |
| **Delete session…** | Deletes the saved conversation and retires its sidebar choices across workspaces. See [Delete a session](#delete-a-session). |
| **Discard draft…** | Removes a browser draft after confirmation. |

Split and Summary remain available from their usual controls. Classic and top-tab navigation keep **×** on each thread.

Closing a thread with pending input, agents, app runners or workflows asks first and names what will stop. Closing a group closes only the members shown in that section. App runners and known workflow runs count as active work. The Web UI checks the thread again before it stops anything. If a conversation was never saved, or its folder is missing, the message says so. Settle never stops work or closes a terminal. Settle and close never delete a conversation, and there is no bulk delete.

#### Shared choices and browser-local state

With persistent Pi sessions, the Web UI server stores the active workspace's pins, pin order, and placement, whether top list or **Settled**, in a private file inside the active Pi profile's `webui` directory at `~/.pi/agent/webui/`, or under `PI_CODING_AGENT_DIR` when set. Storage is scoped per profile, canonical session folder in default per-project or `--session-dir` flat mode, and agent backend. Desktop and authorized remote browsers, including phones, connected to the same Web UI server share these choices and stay in sync live or on reconnect and tab return. An incoming sidebar pin or placement update never steals focus, switches your active thread, or starts Pi. Ordinary thread switches stay independent per browser, while **Save workspace** records the active thread and **Load workspace** restores it across connected browsers.

Choices follow a conversation by its canonical session file and verified session ID, so they survive a new terminal ID, the first save of a new thread, retained restarts such as `SIGTERM` or Web UI restart, and non-preserving shutdowns such as `SIGINT`, a crash, or explicit shutdown. After a non-preserving shutdown, saved threads keep their pins and placements without launching Pi automatically.

**Defaults and activity wake.** A thread with no recorded choice starts in **Settled** if it is an idle saved conversation, and in the top list if it is newly created, working, or waiting for input. New work, pending input, or a newer completion wakes a settled thread back to the top list while keeping any pin. An explicit **Settle** or **Close terminal** clears its pin; **Undo** restores the prior placement and pin unless another edit, a workspace switch, or a file replacement superseded it. A saved thread held as unsettled only by an inactive workspace stays hidden from the active workspace's sidebar and counts while remaining available in the full Resume history picker; **Settled** history remains shared across workspaces.

**What stays local to this browser.** Standalone drafts, unsent composer text, draft titles, draft pins, draft folder choices, sidebar width, **Working**/**Settled** section expansion, scroll position, ordinary thread selection, and open splits stay local to each browser and do not sync through sidebar organization. Shared sidebar and workspace requests never include draft text, titles, pins, or local draft references. Workspace save and load requests may send only boolean flags showing whether local drafts exist or changed, and **Save workspace** and **Load workspace** transmit and restore the saved workspace's active thread across connected browsers. Deliberate actions outside sidebar sync keep their normal behavior: sending a message delivers your prompt to the agent, attachments upload when sent, transcripts load from the server, and choosing **Suggest with AI** on a draft sends a short draft excerpt to your configured summary model. If browser storage is blocked or full, shared server sidebar reads and edits still work; only browser-local drafts, selection, and layout preferences stay limited to the current page with a warning.

**Upgrade and one-time import.** On the first visit after upgrading, a browser imports verified choices from its earlier browser-local sidebar records into the initial workspace once per session catalog. Only recorded values are offered. If two browsers upgrade against the same server, the first accepted value for each missing field wins without overwriting an existing server choice or an explicit Unpin, Settle, or Close. Ambiguous or unverified entries are skipped instead of guessed, and saved threads whose project folder is temporarily missing are reconsidered if the folder returns. The original browser records are left untouched for rollback.

**Conflicts, read-only mode, and errors.** If another device changes a thread before your edit lands, the sidebar updates to the latest server state, shows a notice explaining the conflict, and offers an explicit **Retry** button for your intended change instead of replaying it automatically. If the server's sidebar file is unreadable, corrupted, or written by a newer Web UI version, Web UI leaves the file untouched and switches sidebar organization to read-only mode with a visible notice. In read-only mode, ordinary thread work, creating threads, resuming saved sessions, and closing tabs keep working, while pins, settlement, legacy import, and workspace save, load, and delete stay disabled until storage recovers. Ordinary lock timeouts and transient write failures reject that request without turning the store read-only, so you can retry. Web UI rejects oversize batches above 100 edits or 256 KiB with HTTP 413 before applying any change. Additions that would exceed the 20,000-record or 8 MiB catalog store limit fail with HTTP 507 without evicting saved choices or entering read-only mode, so other edits that stay within the limit can still apply. If a close or delete stops the terminal or removes the file but cannot save the sidebar update, Web UI reports the partial result and lets you retry only the metadata update without repeating the stop or delete.

**Modes without shared sync.** Shared server sidebar organization requires persistent Pi sessions. With `--no-session` or **OMP**, shared sync is disabled and each browser keeps local-only behavior.

#### Saved session list

The sidebar lists saved Pi sessions across projects in the current profile, or in the folder selected with `--session-dir`. An ellipsis in **Settled** means the list is loading. If you see **!**, expand the section and retry. The badge shows **999+** for larger collections. **Show more saved sessions** reveals older entries in batches of 50. Opening the list or unsettling a saved row starts no Pi processes, and a private local index cache under `~/.pi/agent/webui/session-history-cache.v1.json` (or under `PI_CODING_AGENT_DIR` when set) avoids rescanning unchanged session files after a restart. Incomplete scans, such as an inaccessible session root or interrupted read, never erase saved pins or placements. Selecting a closed thread starts it in its original folder. For saved sessions up to 64 MiB (up to 24 MiB of active projected messages), the Web UI can paint the conversation while Pi starts and confirm it when Pi connects. Larger sessions and files that change during the read wait for Pi. Closing its terminal leaves its saved history available. Settled hides saved sessions whose original folder is missing or has been replaced by a file; the saved conversations and their sidebar choices stay intact and return once you restore the folder and reload. Anyone with access to this Web UI can see session titles, folders, and previews of first messages used as titles. Use `--no-session` to disable persistent sessions. OMP keeps its native session picker.

A group can appear in more than one section. Its membership is unchanged; closing a group fragment closes only the sessions listed in that section. Read-only subagent views appear in the top list or **Working** and keep their existing close behavior.

### Rename a thread

**Rename…** opens an editor with the current title. Type a title and choose **Save**. Blank titles are rejected. Draft titles stay in this browser. With persistent Pi sessions, the first message carries the draft title and pin over to the thread. Renaming a live or saved thread updates the conversation.

With `--no-session` or OMP, you can name a draft locally. Its pin carries over when you send the first message. Its local title stays with the draft. The sidebar does not offer AI suggestions or server-side rename in these modes.

**Suggest with AI** asks the summary model chosen in `/summary-setup` for a title. It runs only when you choose it, also when automatic summaries are turned off. The editor explains what will be sent before the request:

- up to six of the earliest messages you typed in that thread, each cut to 400 characters and 1,200 characters in total;
- for a draft, up to 1,200 characters of the draft text, only when you request a suggestion for that draft.

Assistant replies, thinking, tool calls and results, images, attachment lists, quoted assistant passages, expanded skills and files, summaries and other hidden context are removed first. The suggestion appears as editable text. **Restore my title** brings back what you typed. Only **Save** changes the title. A suggestion never starts a terminal, applies a summary or renames another thread, and a late answer for a thread you left is ignored.

The request uses your Pi profile's credentials for that provider. It has a 30-second limit and no automatic retry. Closing the editor cancels it. If summaries are not set up, the model is unavailable or the request fails, the editor shows a short reason and manual rename keeps working. Error messages never repeat your text.

### Delete a session

**Delete session…** works on saved conversations and on open Pi threads, including ones that are working or waiting for input. You do not need to close the thread first. One dialog names the title and folder, warns that deletion can be permanent and that unsent text will be lost, and lists what happens first: cancelling pending input, stopping work and closing the terminal. Active threads use **Stop and delete**. **Cancel** changes nothing.

The Web UI moves the session file to the system trash when one is available. If none is available, it deletes the file permanently. That fallback is covered by the warning you confirmed. Before removing anything, the Web UI checks that the file is still the conversation you confirmed. If the conversation changed, opened elsewhere or gained a new run in the meantime, the delete stops and the list refreshes. The working folder and project files stay in place, including No Project folders.

A delete can partly succeed. If the thread stopped but the file could not be deleted, the dialog reports both results and the conversation returns to **Settled** so you can open it or try again. If the file was deleted but the sidebar metadata or list refresh failed, the thread stays removed and Web UI lets you retry only the metadata update or list reload without repeating deletion.

Delete is unavailable for OMP threads, read-only subagent views, sessions started with `--no-session`, and from remote clients. Saved-session deletion coordinates with this Web UI server only. Another Pi process writing the same file is not coordinated.

## Saved workspaces

In thread navigation, open **Workspaces** for **Save workspace**, **Load workspace**, or **Close all Threads**. The last action still asks for confirmation. **New thread** stays separate.

Workspaces separate groups of active threads, saved unsettled rows, pins, folder groups, and browser drafts even when two workspaces point at the same project folder.

**What a workspace captures.** Saving or switching captures open terminals, saved-only unsettled rows, pin order, custom folder groups, the active thread, and each browser's local drafts for that workspace. An unpinned **Settled** terminal stays outside the workspace even while open. A workspace with zero open terminals can still be saved and loaded when it holds saved unsettled rows, pins, or local drafts. **Settled** history stays shared across workspaces: switching never copies Settled history into a workspace, relaunches settled threads, or settles outgoing threads just because their tabs stopped.

**Named saves and one automatic draft.** You can keep up to 20 named workspaces. **Save workspace** records a named revision; later changes to your working copy leave that saved revision intact until you explicitly overwrite it under the same name. Deleting a named workspace removes only that saved entry and never deletes conversation files, active tabs, or other revisions.

Outside the 20 named slots, Web UI keeps one **Automatic draft** per session catalog. When you load another workspace and the current workspace has unsaved changes or was never saved by name, Web UI saves the outgoing sidebar to **Automatic draft** before stopping tabs and tells you where to find it in **Load workspace**. Switching away from an explicitly saved, unchanged workspace leaves **Automatic draft** alone. A newer automatic save replaces only the previous **Automatic draft** and never deletes conversation files or unsent text. Saved conversations that lose their last workspace reference remain discoverable in **Settled** and the full Resume history picker.

**Local draft recovery across switches.** Standalone drafts and unsent composer text, including text typed in an open Settled terminal, remain private in each browser, scoped by catalog, workspace, and revision or working copy. Returning to a named workspace or loading **Automatic draft** restores the matching local drafts without overwriting newer unsent text, including after another device switched workspaces or after a page reload. If browser storage is full or unavailable, Web UI warns and keeps an accessible copy instead of clearing the composer.

**Switching, confirmation, and recovery.** Loading a workspace stops outgoing tabs without marking them **Settled** or recording **Undo**, and clears any earlier **Undo** target. Active work or unsaved terminals require confirmation. While a **Save workspace** or overwrite dialog is open, Web UI cancels if the active workspace scope changes or storage becomes read-only. While a **Load workspace** confirmation is open, Web UI also rechecks the confirmed open tabs, their identities, and their activity, cancelling without switching if anything changed so you can review the updated list first. If storage fails or the server restarts mid-switch, Web UI reconciles the recorded switch state on recovery without repeating already-confirmed stops or launches and preserves **Automatic draft** when available. If a saved file at a restored path was replaced by a different conversation, Web UI skips launching that member, warns you, and keeps your local unsent text separate for manual recovery instead of attaching it to the wrong conversation.

**Permissions and privacy.** Both localhost and authorized remote clients can list, save, load, and delete workspaces. Shared sidebar and workspace sync stores only thread metadata, folder paths, layout, saved active thread, pins, and placement, and workspace requests may include only boolean flags showing whether local drafts exist or changed. Shared sidebar and workspace sync never transmits unsent draft text, draft titles, draft pins, local draft references, attachments, or message transcripts. Deliberate actions outside sidebar sync keep their normal behavior: sending a message delivers your prompt to the agent, attachments upload when sent, transcripts load from the server, and choosing **Suggest with AI** on a draft sends a short draft excerpt to your configured summary model.

**Storage files and older client limits.** Named v1-compatible workspaces live in `~/.config/pi-webui/workspaces.json`, or `$XDG_CONFIG_HOME/pi-webui/workspaces.json`, and you can override that path with `PI_WEBUI_WORKSPACES_FILE`. Active workspace state, saved revisions, **Automatic draft**, and full sidebar snapshots live in the profile's private `webui` sidebar store. Older Web UI clients read only v1 named entries in `workspaces.json` that contain 1 to 30 open tabs, and saved-only unsettled rows do not count toward that open-tab limit. Older clients cannot see **Automatic draft**, saved-only unsettled rows, pins, zero-tab workspaces, or named workspaces with more than 30 open tabs. Legacy v1 workspaces saved by older clients remain loadable, though path-only legacy entries without a verified session ID cannot prove continuity for private local drafts or shared sidebar choices.

## Managed startup and retained sessions

Launch integrations can opt into startup receipts in Web UI 0.11.6. The integration prepares a receipt before launching its HTTP server, then confirms that the ready server belongs to that startup. Successful confirmation transfers its sessions to normal retained-session management. A later cancellation does nothing to those sessions.

If readiness fails, the integration must stop its HTTP child and cancel its receipt. Cancellation uses a separate local connection, so a paused or unresponsive HTTP process does not prevent it. It stops only provisional sessions recorded for that startup. Existing sessions and sessions adopted by another server are preserved. An empty supervisor created for the cancelled startup also exits when no other startup or controller owns work there. Cancellation never takes over as the active server.

A populated managed start must receive a successful native backend response before it is ready. Confirmation also checks that the same backend is still running; a missing model configuration or exited backend cannot become detached success. Intentional empty launches remain supported.

An unused preparation expires after 12 seconds if no HTTP controller attached. An otherwise empty, unused supervisor then exits after its normal 1.5-second idle grace. This also recovers a lost preparation reply. Attached startups and sessions adopted by another controller are preserved.

The integration's existing readiness deadline remains 12 seconds. Cleanup has a separate budget: at most 2.5 seconds to connect and 10 seconds for a management response. The supervisor bounds provisional cleanup work to 8 seconds, with exact-child SIGTERM followed by SIGKILL after 3 seconds and a further 1-second exit wait. Cleanup errors or deadlines mean completion is unconfirmed; an integration must report failure and may retry the same receipt. They never mean the server detached successfully. Files already written by a provisional session remain on disk; cancellation does not delete session history or roll back settings.

A running supervisor from an older build can lack this feature even after the package files are updated. Managed preparation refuses it before controller attachment and leaves its sessions running. Explicitly shut down that older Web UI when you are ready to end its sessions, then start the new build. Ordinary launches and previously saved session files keep their existing behavior.

Disconnecting does not confirm readiness or cancel a receipt. Integrations must settle receipts explicitly. Outstanding receipts are bounded to 128 per supervisor. If abandoned starts fill that limit, preparation refuses further work; finish their cleanup or explicitly end that isolated supervisor. Completed receipts may be forgotten when capacity is needed, and requests using forgotten receipts are refused. Receipts cannot be transferred to a successor supervisor. Their private launch environment must not be logged or saved in session settings.

The library contract and integration example are in the [contributor guide](DEVELOPMENT.md#managed-startup-api). Existing companion packages do not opt into this capability merely because Web UI was updated.

## Requirements

- Node.js 22.19 or newer
- Pi installed and configured
- A modern browser

## No Project conversations

Press the compact layout's **Pi** button or choose **New thread → No project** to open a fresh conversation without selecting a repository. Each fresh conversation receives its own directory under `~/.pi/agent/webui/no-project/`. If you set `PI_CODING_AGENT_DIR`, the directory is under that agent location instead. Opening an empty conversation does not allocate a folder or start Pi. The first submitted message creates its terminal and directory.

Paste text directly into the empty composer. File attachments require a running session; choose a project or send the first message before attaching files. If you submit a command that opens a dialog and navigate away while its conversation is being created, the command stays in that conversation's draft. Return there and submit it to open the dialog.

Unsent No Project text becomes a **Draft** in the sidebar's top list when you switch away. Drafts are saved in this browser for the same Web UI address, including port. They are not shared with another browser or device. **Discard draft…** asks for confirmation and then removes it; drafts cannot be settled. In Classic and top tabs, **×** on a draft discards it. You can also close the last real terminal: the Web UI returns to an empty No Project conversation without starting a replacement or deleting its working folder. If browser storage is unavailable or full, a message explains that edits remain only in the current page. Copy them before closing or reloading.

Your files remain after closing a tab or deleting its session. Resume, reopen and saved-workspace restoration reuse that conversation's directory. **New session** and `/new` from a No Project conversation open a new tab with a new directory and keep the old tab available. Choosing a project explicitly uses that project folder. Missing No Project folders produce an error rather than silently switching to another folder. There is no automatic deletion of these directories.

These folders separate working files; they are not a security sandbox. Pi still has the permissions and configured resources of the user running it.

## Install

```bash
pi install npm:@firstpick/pi-package-webui
```

Restart Pi after installation.

## Start from Pi

```text
/webui-start
```

The usual address is <http://127.0.0.1:31415/>.

Common options:

```text
/webui-start 31500
/webui-start --no-open
/webui-start --cwd ~/src/my-project
/webui-start --name browser
/webui-start --remote-auth --host 0.0.0.0
```

- `--host <host>` changes the listening address.
- `--port <port>` changes the port.
- `--no-open` prevents automatic browser opening.
- `--no-session` starts without loading a saved Pi session.
- `--name <name>` names the first tab.
- `--remote-auth` enables PIN protection for non-local browsers.
- Arguments after `--` are passed to Pi.

Check a running Web UI with `/webui-status`. Add `detailed` to include tabs, sessions, models, and recent events.

## Standalone launcher

```bash
npm install -g @firstpick/pi-package-webui
pi-webui
```

Useful options:

- `--cwd <path>` chooses the first project folder.
- `--agent pi|omp` selects the backend. Pi remains the default.
- `--pi <command>` overrides the executable for the selected backend. It does not change the backend.
- `--host` and `--port` change the listening address.
- `--output-mode normal|compact-v1` chooses the default output style.
- `--remote-auth` enables PIN protection for non-local browsers.
- `--allowed-host <host[:port]>` accepts an extra name in the HTTP `Host` header, such as a reverse-proxy or DNS name. Repeat it for several names. See [Remote access](#remote-access).
- `--migration-dry-run` previews optional-feature migration without changing packages.

Without `--cwd`, a fresh start opens **No Project** with no active session or Pi child. The first submitted message creates a conversation and its own working directory. Existing supervised sessions and explicit restore information take precedence. This does not enable `--no-session`; conversations still persist normally.

## OMP backend

OMP 19.2.1 is the verified OMP version on Linux. Install and configure OMP separately, and keep Node.js 22.19 or newer on PATH. The standalone launcher uses Pi unless you pass `--agent omp`; the OMP extension's `/webui-start` selects OMP automatically. The browser shows **OMP backend** beside the Web UI version. Use different ports when running both hosts. `/webui-start` refuses to replace a server using the other backend.

```bash
pi-webui --agent omp --pi /path/to/omp --cwd /path/to/project
```

`--pi` and `PI_WEBUI_PI_BIN` are executable overrides for the chosen backend. A custom executable name never selects the backend. `PI_WEBUI_HOST` continues to control the listening address.

OMP discovers its own linked commands, prompts, skills and extensions. Native-excluded skills remain excluded from browser resource controls. Hidden skills remain outside the model catalog. Use OMP configuration to enable them, then reload or restart the session. Tools and Skills retain Session, Global and exact Model selections. An empty selection disables all selectable resources. OMP can retain its host-owned safety tools. Tool choices apply by the next prompt; provider declaration filtering covers the supported OpenAI, Anthropic and Google request shapes. The host can still block an operation independently.

OMP sessions and supervisor state use `~/.omp/agent` by default. On Linux, `omp config init-xdg` moves the default location for new sessions to `$XDG_DATA_HOME/omp/sessions`. Web UI uses that location for session selection and resume. `PI_CONFIG_DIR` selects another OMP configuration directory and `PI_CODING_AGENT_DIR` overrides the agent directory. For a named profile, start the launcher with that profile's explicit `PI_CODING_AGENT_DIR`; forwarded `--profile` is refused because Web UI must know the session root before starting children. `--session-dir` and `--no-session` remain available after `--` and as a Web UI option respectively. Keep the Pi and OMP session directories separate. No session format conversion is performed.

Shared Web UI preferences, including Global and Model resource defaults, remain in `~/.pi/webui/settings.json`. `PI_WEBUI_SETTINGS_FILE` overrides that location for both hosts. Selecting OMP does not migrate these defaults into OMP's native configuration.

Streaming, model and effort controls, native extension confirmation/select/input dialogs, session creation, resume, workspace switching, and server restart use OMP. Direct and supervised launches are verified. Closing, aborting, or starting a new session through the button or `/new` refuses a pending dialog; it does not grant approval.

These controls require the host CLI in OMP mode:

- Pi package updates, optional companion installation/migration, credential management and the native Settings editor. Web UI refuses these operations before changing host state.
- Editing or reordering native queued prompts. Sending follow-ups and aborting are still available.
- Cross-thread fork/clone operations and offline session renaming. Use OMP's native branching and session naming instead. You can still [rewind the open thread](#rewind-this-session), without reverting files.
- Reviewer model defaults applied to Pi's subagent protocol. When those defaults are configured, OMP `task` and `eval` fail closed because that protocol cannot enforce the configured slots. With no configured reviewer defaults and readable preferences, enabled native `task` and `eval` remain available. No default permits a reviewer mismatch.
- Shared server-side sidebar organization for cross-device pin and settlement sync and **Automatic draft** workspace sync, as well as separate-thread **New session** / `/new` creation. OMP keeps browser-local sidebar behavior, existing workspace switching, and in-place thread switching on **New session** and `/new`.

OMP's TUI entry renderer differs from Pi's. Session summary state and commands remain available to the browser; the Pi-specific TUI summary renderer is not loaded in OMP. External summary inference and provider login flows are not part of the local compatibility verification.

If startup fails, confirm `omp --version`, Node.js availability, your chosen executable and OMP model configuration. A backend error is reported directly; Web UI never retries with Pi. On Linux, deeply nested custom agent directories can exceed the Unix socket pathname limit in supervised mode. Use a shorter private agent directory or direct mode with `PI_WEBUI_RPC_SUPERVISOR=0`.

## Settings in chat

In a Web UI session with Pi or OMP, ask “What are my saved defaults?” or “Use compact output and show thinking again.” The agent can use `webui_get_settings` to read saved preferences and `webui_set_settings` to change them across projects. If either tool is missing, check the session's enabled tools. If Web UI reports an older supervisor after an update, finish active work, shut down Web UI fully and start it again.

If you switch `PI_WEBUI_SETTINGS_FILE` while keeping sessions running, reload those sessions before asking the agent to change settings. Each running agent keeps the settings file it started with.

- The default model and thinking level apply to new sessions. Open sessions keep their model and effort. Ask to inherit the host default to clear an override. Changing or clearing the default model requires confirmation because future prompts may go to a different provider.
- Thinking visibility, output processing and saved layout preferences affect how the Web UI displays your work. You can ask to move the Control Deck, resize a panel or change terminal tab placement. Launch options can override saved defaults. Ask for a specific layout value. Clearing a layout preference can let the browser restore its cached value.
- A conflicting layout edit cancels the whole request. Ask the agent to read the current layout before trying again.

Both tools are limited to these preferences. They cannot change access controls, credentials, system prompts, tool permissions, native host settings or browser-only choices such as the Classic or Compact shell. The saved preferences they return become part of the conversation.

## Settings and storage

User settings are stored in `~/.pi/webui/settings.json` by default. An older `~/.config/pi-webui/settings.json` is imported once when the new file does not yet exist.

Common overrides:

- `PI_WEBUI_HOST` and `PI_WEBUI_PORT` set the default address.
- `PI_WEBUI_PI_BIN` overrides the selected backend executable, like `--pi`.
- `PI_WEBUI_REMOTE_AUTH=1` starts with PIN protection enabled.
- `PI_WEBUI_ALLOWED_HOSTS=name1,name2:port` adds allowed `Host` names, like repeated `--allowed-host` options. Both sources are combined.
- `PI_WEBUI_OUTPUT_MODE=normal|compact-v1` sets the default output style.
- `PI_WEBUI_SETTINGS_FILE` chooses another settings file.
- `PI_WEBUI_WORKSPACES_FILE` chooses another named workspaces file, defaulting to `~/.config/pi-webui/workspaces.json` or `$XDG_CONFIG_HOME/pi-webui/workspaces.json`.
- `PI_SESSION_SUMMARY_CONFIG_FILE` chooses another session-summary profile.
- `PI_WEBUI_FAST_PICKS_FILE` chooses another saved-folder list.

Per-catalog sidebar organization stores and the session history index cache live in `~/.pi/agent/webui/` (or under `PI_CODING_AGENT_DIR` when set). Private runtime and recovery files should not be edited or removed while Web UI tabs are active.

## Pi and Web UI updates

In Compact, open **Settings → System → Updates**. In Classic, open **Updates** beside the version numbers. An update indicator also appears in thread navigation when updates are available, a job is in progress, or an error needs attention. Selecting a scope starts work immediately.

- **Pi only** runs `pi update` using Pi on your PATH.
- **WebUI only** checks the global npm installation and the Pi agent's npm installation. It runs `npm update -g @firstpick/pi-package-webui` for the global copy and `pi update --extension npm:@firstpick/pi-package-webui` for the Pi-managed copy. Missing copies are reported and are not installed.
- **Pi and extensions + WebUI** runs `pi update --all` and updates a separate global npm WebUI copy if present. Pi-managed WebUI is already included in the all-extensions command. Pi handles its configured packages normally; `--all` can restore a configured package whose files are missing.

The update commands use your existing Pi and npm configuration. WebUI does not require a specific Pi version or perform ownership, idle-session or post-update health checks. Command failures are shown directly, without retrying with alternative commands. Only one update job runs at a time in this WebUI server. The result reports command exit status, not an independent verification of the new installation.

A progress card stays visible after you select an update. It shows the current command step, elapsed time and recent output. The percentage is a time-based estimate, not a download measurement; slow commands can remain near completion until they exit. Failures and lost connections are shown without claiming completion. Use **Details** to inspect the job’s commands, individual results and output. **Back to progress** returns to the running card; once finished, this control becomes **Back to result**. Opening Updates shows the scope choices, with **Back to progress** only while commands are running. Dismiss closes a finished card. Reopening Updates keeps the concise result text without reopening the dismissed card.

When every command explicitly reports that its target is already up to date, the compact result shows only **Already up to date**, the component name, and Details/Dismiss controls. No restart is needed; output and timing remain available in Details. Successful output that does not identify whether anything changed is reported as commands completed.

The server stays running during the commands. Restart WebUI after successful updates to load changed code. Progress and command results remain available while that server process runs; they are not a durable update history after a server restart. If a connection or process is lost during an update, inspect the host before rerunning the commands.

Only localhost can start updates. Package lifecycle scripts run with your existing configuration and are not sandboxed. The updater does not elevate permissions, and native package updates cannot be automatically rolled back. Review command output for private information before sharing it. If a command reports `EROFS`, its installation is on a read-only filesystem. Use a writable installation or run outside the read-only sandbox; the updater does not change mounts or permissions.

## Session continuity

Each browser tab remembers its own active thread or draft on refresh. Opening a session link still selects the linked thread. If you switch threads afterward, refreshing returns to the one you selected. A split reopens only while both threads are still available. Refreshing never creates a replacement thread or sends a prompt. On initial load or reconnect, the composer waits until the active thread or draft finishes loading before accepting input so early typing is not lost.

The compact sidebar remembers how many saved sessions you revealed and restores its scroll position once the list loads. Width and section preferences still apply across the browser. The phone layout returns to your last destination. The transcript keeps following new output if you were at the bottom. If you scrolled up, it restores the previous scroll offset, which can shift relative to a message if the layout changes.

This requires browser storage. The browser tab temporarily stores view details, including the folder of a blank conversation. If storage is blocked, the Web UI uses its usual startup selection. Save file edits and keep the original attachment files available before refreshing.

The working-directory picker accepts a direct path for first, new, and split terminals and for cwd changes. On Windows, enter a rooted drive path such as `C:/` or `D:/project` to switch drives. From a drive root, **Parent** opens a **This PC** view listing ready filesystem drives; choose a drive to browse its root. **This PC** is navigation-only, so search and direct path entry remain available while selecting, creating, or pinning that virtual location is disabled. Web UI loads and validates a directory before it can be selected; an invalid or unavailable path remains in the field so you can correct it.

**Escape** or **Cancel** closes the directory picker even while a folder is loading. Cancellation returns keyboard focus to the visible control that opened it, unless you have moved to another tab or view. The **New thread** palette and the empty-screen folder dropdown render in the top layer, so scrolling lists cannot clip them.

When tabs span multiple working directories, a directory with one tab stays a normal, non-dropdown tab. Hover over it—or focus controls within it—to reveal **+ Thread** directly below, matching the placement used by grouped terminal menus without repeating the current tab. Directories with multiple tabs continue to use the grouped terminal menu.

Restarting only the Web UI normally keeps managed Pi tabs, working folders, saved sessions, and active work connected to the replacement server. Choosing a saved session from `/resume` opens it in a separate terminal tab and leaves the current terminal unchanged.

Continuity requires the same Pi configuration location and Web UI port. It does not preserve app-runner processes or an active model request across a machine restart, power loss, explicit shutdown, or supervisor failure. Saved transcript history can still be reopened afterward. Shared sidebar pins and placement for saved threads survive both retained restarts and non-preserving shutdowns without launching closed threads automatically, while unsent drafts remain in browser storage on that device.

Use **Stop** when you intend to terminate managed tabs. Do not manually delete runtime state while tabs are active.

## Session titles and summaries

Tabs use automatic naming from the first prompt unless you provide an explicit name. Run `/summary-setup` to choose the summary model, automatic generation, title behavior, prompts, and optional latest-summary context.

Summary generation is opt-in. It uses the active user message, final assistant response, and tool names; it excludes thinking, images, tool arguments and results, credentials, and hidden provider data. Failed refreshes keep the previous successful summary.

Use `/summary`, `/summary refresh`, or `/summary workspace` to view, refresh, or compare available summaries. Turn off automatic generation to stop recurring model calls without deleting saved prompts or previous summaries.

The sidebar's **Suggest with AI** button uses the same model and reasoning setting but sends a smaller, user-text-only excerpt. It never writes a summary. See [Rename a thread](#rename-a-thread).

## File viewer

The Files panel opens UTF-8 text in Source mode, renders Markdown in Preview mode, and displays supported raster images as read-only previews. Image support covers PNG, JPEG, GIF, WebP, and AVIF. SVG, PDF, video, audio, and other binary formats are not rendered in the viewer; use **Open in Default Editor** from the file row instead.

In Compact with one conversation open, the viewer moves below the chat when there is too little room beside it. Your unsent message stays in place. When the panes sit side by side, drag the divider or focus it and use the arrow keys to resize the viewer. If the window, sidebar or Inspector limits the width, trying to widen the viewer past that limit preserves your saved width for when space returns.

Select the magnifying glass beside the file view modes or press `Ctrl/Cmd+F` with focus in the viewer. Search works in Source, Markdown Preview and Changes. In narrow viewers, open the three-dot menu for **Open in Default Editor**. Save and Close stay visible.

In Source, type your search. Once the first match is highlighted, press `Escape` to edit it directly. Use `Enter` to move to the next match. Searching keeps the matching line visible without opening the selection comment bar. To comment on text, close search with Escape, select text in the editor, add your comment, and choose **Send**.

Text and image reads remain scoped to the active tab's working directory and its existing path-confinement checks. The viewer limits each file to 2 MiB. Image previews cannot be edited, searched as text, or sent as text selections. Git-originated image opens still begin in Changes mode when a bounded Git snapshot is available, with Preview available alongside it.

## Optional features

In Pi mode, every server start performs a bounded, read-only startup audit of optional companion packages. Missing, unregistered, or older companions appear in the Optional features panel without blocking the core Web UI. The Guided Git entry installs `@firstpick/pi-extension-git-guided-workflow`, which registers the launcher and native commit-message, branch-name, and pull-request generation commands as one Pi package.

Prompt-impact indicators distinguish initial system-prompt text (`+`), conditional text that can appear while a session is running (`+...`), and packages with no measured system-prompt text (`-`). Bundled skill declarations count toward the package indicator. Tool schemas and ordinary user or tool messages are not counted.

- **Migrate…** reviews and installs selected legacy companions.
- **Later** dismisses the startup reminder while leaving migration available in settings.
- **Retry failed** retries only failed package installs.
- **Copy commands** provides manual Pi install commands.
- **Recheck** repeats the read-only package check from a conflict warning.
- **Reload** in the startup warning repeats the package check and reloads the active Pi thread when companions are ready. For a draft, it only checks packages. If the thread is busy, wait for it to finish and try again.
- **Install all** selects companions eligible for bulk installation. A section's **Install missing** limits that selection to its section. Both use one confirmation, install sequentially, and continue after individual failures. Features with unknown status, registration problems, conflicts, updates or disabled access may need individual review. The summary explains exclusions; check each card's available action before proceeding.
- Configurable loaded companions show separate **Enable/Disable** and **Setup** actions. The loaded **TUI Skills command** and **TUI Tools command** rows open the browser-native Skills Setup and Tools Setup dialogs. Native questionnaires use the real active-session `questionnaire` tool state and expose only direct **Enable/Disable** access controls.

Installs run one at a time and never invent percentage progress. Busy tabs are not restarted without a visible follow-up action. For unattended migration, use `--migrate-optional-features`; use `--migration-dry-run` to print the planned audit-selected migration without changing packages.

You can also install a companion directly with Pi, for example:

```bash
pi install npm:@firstpick/pi-extension-stats
```

Re-running the same `pi install npm:<package>` command is the supported update path.

## Normal and compact output

Normal output shows the full live tool and response stream. Compact output keeps the current tool status and final answer while omitting most intermediate details from the live display.

Completed responses replace streamed drafts, including shortened or removed thinking. Refreshing history does not restore text removed by the provider. On older Pi releases, tool arguments stay hidden until Pi identifies the tool, which may happen only when argument generation completes. This keeps Intercom transport content out of the main transcript.

Choose the mode under **Controls → Output processing** or **compact Settings → System**, then select **Compact**. The stable setting and command-line identifier is `compact-v1`. The setting affects display only; it does not change Pi prompts, tools, models, saved transcript meaning, or inference.

## Code block syntax highlighting

Fenced code blocks in agent output, release notes, session summaries, and the Markdown file preview are colored automatically from the language written after the opening fence, for example ` ```python `.

Recognized languages and their aliases:

| Language | Accepted after the opening fence |
| --- | --- |
| Python | `python`, `py` |
| JavaScript | `javascript`, `js`, `jsx`, `mjs`, `cjs`, `node` |
| TypeScript | `typescript`, `ts`, `tsx` |
| Shell | `bash`, `sh`, `shell`, `zsh` |
| PowerShell | `powershell`, `pwsh`, `ps1` |
| Windows command scripts | `cmd`, `bat`, `batch`, `dos` |
| JSON | `json`, `jsonc` |
| INI and properties | `ini`, `cfg`, `conf`, `properties` |
| TOML | `toml` |
| YAML | `yaml`, `yml` |
| Diffs and patches | `diff`, `patch` |
| SQL | `sql` |
| Stylesheets | `css` |
| Markup | `html`, `htm`, `xml`, `svg` |
| Container files | `dockerfile`, `docker` |
| C and C++ | `c`, `h`, `cpp`, `c++`, `cc`, `cxx`, `hpp`, `hxx` |
| Java | `java` |
| Go | `go`, `golang` |
| Rust | `rust`, `rs` |
| C# | `csharp`, `cs`, `c#`, `dotnet` |

Behavior and limits:

- Colors come from the active theme's **Syntax Highlighting** token group, so highlighting follows your chosen light or dark theme. Editing those tokens under **Controls → Interface → Theme → Customize…** changes code colors immediately.
- A block without a language, with an unrecognized language, or larger than 50,000 characters or 2,000 lines is shown as ordinary unhighlighted text.
- Highlighting is display only. Copying a code block, selecting text, and searching the transcript still return the exact original source, and nothing is sent anywhere for analysis.
- Coloring is intentionally approximate rather than a full language parser. Unusual constructs such as nested string interpolation, shell heredocs, PowerShell here-strings, or embedded scripts inside markup may be colored imprecisely; the code text itself is never altered.
- Fenced `mermaid` and `mmd` blocks keep rendering as diagrams instead of highlighted source.

## Codex subscription usage

The **Codex Usage** panel prefers your installed Codex CLI as its usage source. Run `codex login` and sign in with ChatGPT, verify with `codex login status`, then choose **Refresh usage** in Web UI. It reports the CLI account's subscription windows and reset times without starting a model turn, opening a Codex conversation, or redeeming usage resets. API-key and other provider logins cannot supply these subscription numbers.

Codex CLI's login is separate from Pi's. The panel labels **Codex CLI account** and warns that these limits may differ from Pi's newer ChatGPT-plan allowance. Sign into the intended account in Codex CLI. Web UI does not compare or display account IDs or email addresses, and choosing this source does not change Pi's login or model.

Codex CLI must be available to the account and environment running Web UI. It uses the CLI's existing configuration and `CODEX_HOME` if you have set it. Set `PI_WEBUI_CODEX_BIN` to an executable path if `codex` is not on that environment's PATH. Windows native executables and the standard npm installation are supported without a command shell; custom Windows script launchers need an executable or JavaScript entry point instead. Restart the Web UI after changing its launch environment. The adapter was verified with Codex CLI 0.162.1; older or incompatible versions fall back rather than starting model work.

The CLI check has a 15-second deadline plus bounded process cleanup. Concurrent requests share one check, successful results are cached for 30 seconds, and **Refresh usage** requests a fresh check. Failures are not cached. A missing CLI, missing ChatGPT login, timeout, or unusable response triggers the legacy fallback. Its source label makes the change visible.

The fallback uses a supported legacy Pi Codex subscription OAuth login. Keep Pi and Web UI on the same `PI_CODING_AGENT_DIR` when using a custom configuration location. Pi's newer **OpenAI → Sign in with ChatGPT** token cannot supply this legacy usage reader and is never refreshed or forwarded for that purpose. If neither source works, check [ChatGPT usage](https://chatgpt.com/settings/usage) directly.

Codex CLI manages its own authentication and normal token refresh. Web UI does not read its credential files, request a login flow, scrape terminal output, or publish raw CLI diagnostics. Tokens, email addresses, account IDs, and other raw account details never reach the browser. The legacy reader keeps Pi OAuth credentials server-side too.

## Codex subscription Fast mode

The optional `@firstpick/pi-extension-codex-fast-mode` companion adds a **Normal / Fast / Ultrafast** selector under **Codex Usage**. Normal is the default. The preference belongs to the active Pi session branch, and changes are blocked while that tab is busy. The displayed mode is a preference, not proof that OpenAI accepted the tier.

Fast increases usage. Current Codex documentation lists 2.5× Standard included subscription usage and 2× purchased-credit or Enterprise pay-as-you-go usage for supported models.

Type `/fast-mode-` in chat to see [settings commands](../pi-extension-codex-fast-mode/TECHNICAL.md#change-one-setting-from-chat). Use `/fast-mode-settings` to inspect your preferences or `/fast-mode-default fast` to save Fast as the default. Run `/fast-mode-activation all` to include new Web UI tabs and unattended sessions. The `/fast-mode-setup` menu is available in a Pi or OMP terminal. Only terminal choices update the remembered speed. The browser always asks before you select Ultrafast manually. Automatic Ultrafast requires **Never** for confirmation and can increase usage in unattended jobs too.

The extension lists supported subscription models. Older versions offer Ultrafast only for GPT-6 Astra. Access depends on model and plan, including Pro $500 or eligible Enterprise/Edu workspaces. Check [current speed costs and requirements](https://learn.chatgpt.com/docs/agent-configuration/speed) before selecting it. Workspace permissions, spend controls and inference residency can limit access.

Update both the extension and Web UI for the third mode. If you switch models, a restored Ultrafast preference can remain selected but inactive. Choose Normal to remove either override. Turning off the optional integration disarms both enabled modes before hiding the control. See the [extension technical reference](../pi-extension-codex-fast-mode/TECHNICAL.md) for commands, migration, rollback, and eligibility details.

## Scoped models

A scope is Pi's `enabledModels` list: the models the footer picker offers and `Ctrl/Cmd+P` / `Shift+Ctrl/Cmd+P` cycle through. A Project list (`.pi/settings.json` in the thread folder) takes precedence over the Global list. A `--models` launch argument overrides both for that session. The Global list lives in the Pi profile your threads use: a forwarded `--agent-dir <dir>` (after `--`) takes precedence over `PI_CODING_AGENT_DIR`, as in Pi. You can also use a local `file://` URL or, on Windows, a drive path such as `/c/profiles/work`. A relative directory starts from the selected project folder. For No Project, WebUI resolves a relative profile path from its launch folder. The draft and first message use that profile and ignore project settings in the launch folder. The editor, the footer, cycling and new-conversation defaults all read and write that same profile.

**Starting model of a new conversation.** Without a choice for that draft, a WebUI default model or a `--model` launch argument, a new conversation shows the model Pi will start with: your saved Pi default when the scope contains it, otherwise the first model of the scope. Saving a scope updates this right away.

**Choosing a model without a scope.** When neither layer sets a list, the footer **Model** chip opens the searchable, provider-grouped catalog. In a new conversation the choice is kept with that draft and applied when you send the first message. If Pi rejects it, the message stays in the composer and nothing is sent. The choice does not change your default model or save a scope.

**Picker states.** The footer picker tells apart loading, a failed load (**Retry**), no available models, and a saved scope that matches no available model. In the last case, choose **Browse all models** to pick from the catalog for this thread, or **Edit scoped models…** to fix the list. If Pi stops, the picker clears the previous choices and offers **Retry**. Switching threads, drafts or folders clears the previous list first, so the picker never offers another workspace's models.

**Editing.** Open the editor with `/scoped-models`, **Settings → Models and resources → Model cycling**, **Edit scoped models…** in the footer picker, or **Scoped models…** in the model catalog.

- **Save to** chooses **Global** or **Project**. It starts on the layer that supplies the active list, or Project when none does. Without a project folder only Global can be saved.
- Search filters by provider, model ID or name. Provider checkboxes select every shown model in that provider. **Select all** (or **Select all shown** while searching) and **Clear selection** change only the checklist.
- **Cycle order** lists the selection in saved order. Use the arrow buttons or `Alt+Up` / `Alt+Down` to reorder, and **Remove** to drop an entry. Entries that are not in the current catalog stay in the list, marked **unavailable**, until you remove them.
- **Save** (`Ctrl/Cmd+S`) writes the list as exact `provider/model` IDs in the shown order. An empty selection is never saved as "all models".
- **Use all models** removes the Global list. On Project it saves an explicit empty list, so all models are offered even when Global has a list. **Inherit Global** removes the Project list so Global applies again.
- **Edit as patterns** edits the raw list, one entry per line, for wildcards such as `anthropic/claude-*` or effort suffixes such as `provider/model:high`. A layer that already uses patterns opens in this mode. **Use checklist** asks Pi to resolve the text currently in the box, for the layer you are editing, and lists the matching models; exact IDs that are not available stay in the list as **unavailable**. Pi also matches a `provider/model` entry by prefix, so `openai/gpt-5` selects `openai/gpt-5-mini` when no exact `gpt-5` exists. Such entries count as patterns, not unavailable IDs, in both layers. Whenever a save would drop a saved wildcard, effort suffix or bare model ID, Web UI asks first, even if you switched back to patterns in between, because new provider models will no longer match and effort suffixes are lost.
- **Refresh** reloads the saved lists. Closing the editor with unsaved changes asks before discarding them, and nothing is written.

**When changes apply.** Saving updates the footer picker and Web UI `Ctrl/Cmd+P` cycling immediately. Pi's own model cycling reads `enabledModels` when a session starts, so it uses the new list in future launches; open terminal sessions keep their own list until they restart, and Web UI never restarts them for you. If the session was started with `--models`, the editor says so and saved changes apply to launches without that argument.

**Large catalogs.** A saved list can contain up to 1,000 entries, each up to 512 characters. Choose **Use all models** to include the whole catalog, including models added later. A pattern like `anthropic/*` includes current and future models from one provider.

**Saving and recovery.** WebUI changes only `enabledModels`. Editing pauses during confirmation, conversion and saving. If the catalog fails to reload after a save, the activity log confirms the save and the footer offers **Retry**. If someone else changes the saved scope, your edits stay in the editor. Choose **Refresh** to load the latest list. Fix malformed Pi settings in a text editor before trying again. WebUI can follow a linked Global settings file, but it refuses to write through a linked project `.pi` folder or settings file. OMP sessions are read-only.

WebUI keeps the three most recent backups of each settings file under `settings-backups` beside the WebUI settings file. Each backup folder contains a `source.json` that identifies the original file. To recover a list, copy just `enabledModels` from the desired backup into the original file so you keep later changes to other settings. Backups contain the full settings file. Keep them private.

## Footer scoped-model layouts

Right-click the Git footer **Model** box, or focus it and press the Context Menu key or `Shift+F10`, then choose **Toggle advanced**. Flat mode keeps the existing drag and `Alt+Up` / `Alt+Down` reorder controls. Advanced mode displays providers in alphabetic columns and preserves the configured scoped-model cycling order inside each provider. On desktop, the picker grows with the provider count and overlays side panels when it needs their screen space. It stops at the viewport gutter and scrolls the provider row internally when more columns remain. On narrow screens, provider groups stack vertically so the picker stays within the page. While advanced mode is active, the same context-menu action is labelled **Toggle Simple**.

In advanced mode, `Left` and `Right` move between providers while retaining the current row when possible. `Up`, `Down`, `Home`, and `End` move within a provider. `Enter` or `Space` applies the focused model; `Escape` closes the picker and returns focus to the Model box. Arrow navigation alone never changes the active model.

The flat-or-advanced choice is a browser-local display preference. It persists across reloads and synchronizes between same-origin Web UI tabs, but it does not change Pi settings, scoped-model order, server state, or another browser's choice.

## Tool and skill scopes

The browser-native tool and skill selectors offer **Session only**, **Global default**, and **Model default** scopes. The extension-owned TUI `/tools` and `/skills` commands use the same scopes and saved state. Tools and skills resolve independently: a session choice wins over an exact case-sensitive provider/model profile, which wins over the global default and then Pi's runtime default. WebUI does not register either TUI command; they belong to `@firstpick/pi-extension-tools` and `@firstpick/pi-extension-setup-skills`.

After Pi successfully selects a model, its exact tool and skill profiles apply immediately for resource types that are not pinned by the current session; no reload or selector reopening is needed. A model with no profile falls back through the global and runtime defaults. Choosing a model inside a profile editor selects the profile to edit—it does not switch the active Pi model.

Use **Use inherited defaults** to remove the selected session, global, or model override. Session choices are stored on the active branch and remain effective when that branch is resumed. Global and exact-model saves do not rewrite an explicit session choice. Empty selections intentionally enable no resources; inherited selections are distinct from empty selections. Profiles can reference only tools and skills already discovered by Pi, and unavailable saved names are retained for later sessions.

Tracked skill files appear as selectable tags above the composer. The strip keeps as many tags visible as fit; **+X** opens a bounded list above the strip containing only the hidden tags. Select an item to open the same skill editor. The list closes after selection, outside interaction, `Escape`, tab/session rerendering, or when resizing makes every tag visible.

When the browser page is hidden, the Web UI closes that page's live event stream so the browser cannot accumulate serialized output frames for later parsing and DOM rendering. Merely moving focus to another visible window does not pause streaming. On return, it first fetches authoritative tabs, state, and transcript snapshots, reconnects live events, and refreshes nonessential panels during browser idle time. Pending extension prompts are replayed by the server after reconnection, and completed output remains available from the authoritative transcript.

## Append-system prompt selection

The command palette action **/append-system** opens a picker for one global WebUI append-system prompt override. The scan starts from exactly two visible roots: the active Pi tab's working directory and your `~/.pi` folder. It checks at most 2,048 directories to a maximum visible-path depth of 10, returns at most 256 candidates and 64 diagnostics, and matches only the exact case-sensitive visible filename `APPEND_SYSTEM.md`. Root, folder, and file symbolic links are followed, including links whose targets are outside both visible roots. Candidate rows keep the visible linked path. Broken links and links to unsupported file types are skipped with bounded diagnostics, and the scan never reads or displays prompt contents.

**Trust warning:** a followed link can make the picker scan directories or load a prompt anywhere the Web UI process can read. Check both the link and its current target before selecting it. Link cycles and repeated targets remain bounded, but a link may be retargeted later.

The saved choice is a global WebUI setting, discovered through the active tab's working directory but applied to every new or reloaded WebUI Pi tab. It persists in private WebUI settings and its visible path is passed to newly launched Pi processes as a `--append-system-prompt` argument; a running session keeps its current instructions until restart. The exact global default path `~/.pi/agent/APPEND_SYSTEM.md` is not shown as a separate candidate because **Use Pi default discovery** already represents it. Submitting or previously saving that exact path is also treated as default discovery, without a redundant launcher override. Project-local defaults and nested alternatives such as `~/.pi/agent/minimal/APPEND_SYSTEM.md` remain selectable.

After a changed save the picker asks once whether to restart the active Pi tab. Cancel keeps the saved choice ready for the next manual reload or new tab. A saved visible path remains valid if its followed target changes to another regular file. If the link breaks, resolves to an unsupported type, or the visible path otherwise stops being valid, it stays visible in the picker marked as invalid with a diagnostic, and launching falls back to Pi's normal `APPEND_SYSTEM.md` discovery until you pick a valid file or choose **Use Pi default discovery**.

Hover a terminal tab to see `Append-system prompt: <path>` when that tab's Pi process started with an effective WebUI-selected non-default prompt. A grouped item reports its own prompt, while a collapsed group reports its active represented tab. Tabs using default discovery omit the line. Changing the saved choice does not rewrite existing tabs; their launch-time information changes only after a full Pi-process restart or tab recreation. The tooltip displays only the validated visible path and never reads or shows prompt contents.

Discovery and saving are localhost-only; a request rejected from a non-local browser shows a clear error in the picker and changes nothing. User-supplied Pi launcher arguments are still appended after the saved override. Pi appends repeatable `--append-system-prompt` inputs in argument order, so both the saved prompt and any later launcher prompts contribute in that order.

## Events and session-tree navigation

Visible non-Intercom tool start, finish, and failure rows in **Events** show the tool name, lifecycle status, a shortened call ID, completion duration when a matching start was observed, and a bounded path only for a small set of file-oriented tools. The panel never displays unrestricted arguments, raw results, or tool output. Select any event row to keep the existing jump-to-chat behavior.

Use the **Show** selector above the log to choose **All events**, **Errors / failures**, **Warnings**, **Tool activity**, or **Tree available**. The active filter hides nonmatching rows without discarding them, changing the 120-row browser history bound, or altering warning/error notices and unread counts. The choice is stored in browser-local storage, applies to new rows immediately, and synchronizes across same-origin Web UI tabs. A count reports matching and total rows; an empty message appears when the current history has no matches.

Successful subagent Auto-Clear activity uses one page-local event row. Each cleanup adds its cleared-run count to that row, refreshes the timestamp, and moves the row to the top. Manual cleanup and Auto-Clear failures remain separate events. Switching the active terminal clears this counter with the rest of the browser-held Events history.

Right-click any event row, press the Context Menu key, or press `Shift+F10` to choose **Detailed** or **Compact** display. Detailed is the default. Compact hides the secondary target, status, duration, and call-ID line, reduces row spacing, and keeps the timestamp and summary visible. Tool rows retain a colored left accent so starts, finishes, and failures remain distinct. The choice is stored in browser-local storage and applies across Web UI sessions in that browser.

A tool lifecycle row with a stable call ID also offers **Tree…**. Choose it to resolve the row against the current persisted session tree. Start rows select the tool-call boundary. Finish and failure rows select the result boundary when available, otherwise the call boundary. General Web UI status events do not offer Tree navigation.

Before navigation, Web UI confirms that the current session branch will change, later entries will remain in the tree, no automatic branch summary will be generated, and `/tree` can navigate back. Cancelling sends no navigation request. Accepting navigates with summarization disabled, refreshes the active tab, and shows normal `/tree` feedback.

An unpersisted, removed, or stale boundary produces visible feedback and leaves the session unchanged. The same is true when no persistent session is available or the server rejects navigation while Pi is busy. Retry after the tool boundary has persisted or the active run has settled; use the full `/tree` selector when you need another branch or optional abandoned-branch summarization.

## Fork from a completed answer

Choose **Fork from here** beside **Copy** to open a new thread with the conversation through that answer. The composer starts empty. Your original thread keeps its later messages and unsent draft. To change an earlier prompt instead, see [Edit an earlier message](#edit-an-earlier-message).

Forking requires Pi with session storage enabled. It is unavailable with OMP or `--no-session`. Wait for compaction to finish. If the session or branch changed, reload the thread and select the answer again.

## Edit an earlier message

Choose **Edit & retry from here** (`↺`) on one of your messages, edit the text, then decide where to continue:

| Choice | Conversation | Files |
| --- | --- | --- |
| **This session: Keep file changes** | Rewinds the open thread to just before the message | Not changed |
| **This session: Revert files too** | Rewinds the open thread to just before the message | Restored to the checkpoint saved before the message |
| **New fork: Fork only** | Opens a new thread and puts the edited prompt in its composer | Not changed |
| **New fork: Fork & run** | Opens a new thread and sends the edited prompt | Not changed |

### Rewind this session

A rewind keeps the same session and all earlier messages. Later messages leave the active conversation, but remain in the session file. Use `/tree` to return to them.

Your edited prompt goes into the composer and is not sent. If the composer already holds a draft, the draft follows the edited prompt. Original images and uploads are attached again. Uploads other than images are kept for about 24 hours; Web UI names any file it can no longer attach.

Rewinding needs session storage, so it is unavailable with `--no-session`. Finish or stop the current run, send or remove queued messages, and answer any open question first. If the conversation changed after you opened the dialog, close it and open it again. Rewinding with **Keep file changes** also works with OMP.

### Revert files

Before each prompt you send from a separate Git worktree, Web UI saves a checkpoint of its files. **Revert files too** is available only when that checkpoint exists. The dialog lists what it will change, up to 200 entries of each kind: files it restores or deletes, folders whose permissions it restores, and files whose staging it resets. If something changes after the list was shown, nothing is reverted and you can check the new list.

> [!WARNING]
> Reverting covers every change in the worktree since that message, including your own edits and changes made by other programs. Web UI cannot tell who made a change.

Reverting restores the content, permissions and group of tracked and untracked files, the permissions of their folders, and what was staged. It never changes commits or anything outside the worktree. These rules decide what happens to a file:

| File | What a revert does |
| --- | --- |
| Tracked by Git, or untracked and not ignored when you sent the message | Restores it, even if you deleted it or Git ignores it by now. The list then says **now ignored by Git**. |
| Added since the message, and now tracked or not ignored | Deletes it |
| Added since the message, and now untracked and ignored | Leaves it in place and does not list it |
| Untracked and ignored when you sent the message | Neither saves, changes nor deletes it |

A database file follows the same rules as any other file. An SQLite file that Git does not ignore is restored to its old content, and a program that has it open can lose data or damage it. Ignore such files, or stop the program before you send prompts and before you revert.

While files are being reverted, Web UI refuses its own prompts, app runners, file changes and new threads that would use the same worktree. Threads in other folders keep working. Stop any editors, terminals, other Web UI servers or programs that might write to this worktree before reverting files.

**Revert files too** stays disabled, with the reason shown, when:

- the thread uses the main checkout or a folder without Git;
- another open thread uses the same worktree or an overlapping folder, or another session has used it since the message;
- the branch or its commits changed since the message;
- an app runner or subagent in the thread is still working, or another thread's app runner uses the worktree;
- the message was sent before this feature was available, or was steered or queued into a running turn;
- the worktree uses submodules, nested repositories or sparse checkout, a merge or rebase is in progress, or the index contains intent-to-add entries created with `git add -N`;
- an affected path has ownership, an access control list, permission bits or hard links that Web UI cannot restore safely, or replacing a folder would remove entries missing from the checkpoint;
- the Git object store is accessible to other users or redirects object storage through symbolic links;
- you use OMP, Git older than 2.41, a system other than Linux with GNU `ls`, or a remote browser. Files can only be reverted from the computer that runs Web UI.

Each worktree keeps its latest 100 checkpoints. Web UI skips a checkpoint when more than 50,000 files or 512 MiB changed, or when saving takes longer than 15 seconds. After such a timeout, it saves no more checkpoints until the thread is reopened. Checkpoints and backups are stored in the repository's Git data, not on a branch, and are not pushed by a normal `git push`. They contain untracked files that Git does not ignore, so keep secrets in ignored files.

Checkpoints do not cover extended attributes or empty folders.

If a message says that another process is saving or reverting files, wait for it to finish. A lock left by a process that has ended is normally removed automatically. If the message stays and no Pi or Web UI process uses the worktree, delete the lock file it names.

### Undo a file revert

Before changing files, Web UI saves their current content, permissions and staging as a backup and shows its name. The latest 20 backups per worktree are kept until the worktree is removed.

To go back to a backup:

1. Stop Web UI, close every Pi thread and terminal session that uses the worktree, and stop other programs that change its files.
2. Open a terminal in the worktree and list the backups:

   ```bash
   pi-webui rewind-backup
   ```

3. Show what one of them would change. This changes nothing:

   ```bash
   pi-webui rewind-backup <name>
   ```

4. Check the list, then run the command printed below it. It ends in `--apply <code>`. The code is only valid for the files you were just shown.

This makes the worktree match the backup. It **overwrites** files that differ from it, including edits you made after the revert. It **deletes** files that were added after the backup, except those that Git ignores now or ignored when the backup was saved. It also restores permissions and staging, so what was staged is staged again and untracked files are untracked again.

Your current state is saved as another backup first, and the command prints its name. You can use that name to undo this step the same way. If something fails midway, the command puts the files back as they were.

The command refuses to run while a session is open in the worktree, or when the worktree is on another branch or commit than the backup. The message then names the branch and commit to go back to. It also refuses files that a revert refuses. Use it as well if Web UI or the computer stopped during a revert.

If the conversation cannot be rewound after files were reverted, Web UI puts the files back. If the agent does not answer, Web UI cannot tell whether the rewind happened. It leaves the files reverted, shows the backup name, and asks you to reload the thread.

## Cite an assistant reply

**Reply to this message** adds a quote after your current draft and focuses the composer. You can keep typing before sending. For answers longer than 8,000 characters, the quote includes the beginning followed by an ellipsis. Use **Cite** to choose a different passage.

Select up to 8,000 characters within one completed assistant reply. Choose **Cite** or press Tab to focus it and Enter to insert the quote. The optional comment opens beside the selection. Enter saves it, Shift+Enter adds a line, and Ctrl+Enter or Cmd+Enter saves and sends the prompt. Escape cancels the comment edit and keeps the quote. Comments also have an 8,000-character limit.

The quote chip shows your comment or a preview of the passage. Hover or focus it to read the surrounding text. Select the chip in a draft or sent message to return to the source. If the passage has changed or is unavailable, the saved quote remains readable. Use the pencil to edit a draft comment. Delete the chip like a character to remove the quote.

Quotes and comments follow the existing browser draft and prompt history settings. Both count toward prompt size. The surrounding preview stays in the browser. Check the selected text for sensitive material before sending.

## Message feedback

Hover over a completed assistant reply or tool result, or tab to the **Feedback** speech bubble. On touchscreens the button stays visible. Your selected reaction replaces the speech bubble. Select it again in the menu to remove it or choose another reaction to replace it. **Avoid this** accepts an optional note. The tray holds up to 20 drafts per thread in browser memory. Switching threads preserves drafts. Reloading the page discards them.

- During a run, **Steer** lets Pi act at the next opportunity, usually after a tool call. **Follow-up** queues one message for after the run finishes. Both send the tray independently of the prompt you are editing.
- When idle, **Send & create LEARNING** asks Pi to create or update a learning note. Pi never submits drafts automatically when a run finishes.
- Use **×** to remove one draft. **Clear** removes all unsent feedback in this thread and reads **Clear all** when you have multiple drafts. Hover over either button or focus it with Tab to see what it removes. Successful delivery removes the submitted items. If delivery fails, check the queue before retrying, especially after a connection loss.

Right-click **Feedback** and choose **Hide Message feedback** to hide the controls across threads. Restore them in **Control visibility** under **Workspace toolbar**. Existing drafts remain accessible in the tray.

## Global control visibility

Right-click a supported workspace, Control Deck, composer, workflow, attachment, or input-frame tag control. Its direct menu offers **Hide**, **Open setup**, **Show all**, and **Reset defaults**. Right-click empty space in a marked toolbar, Control Deck header/footer, or composer region for the complete grouped menu, which also offers **Open setup**. The menus support the Context Menu key and `Shift+F10`, arrow keys, `Home`, `End`, `Escape`, and normal outside-click dismissal.

**Open setup** groups the optional controls available in your layout. Clear a checkbox to hide a control or select it to allow the control to appear. Changes save immediately. **Escape** and **Close** dismiss the dialog and normally return focus to the invoking control. If that control was hidden while setup was open, focus returns to the prompt instead. On narrow screens the catalog scrolls inside the dialog while the quick actions and Close remain available.

**Show all** records an explicit state in which every supported item may appear. **Reset defaults** removes the explicit choice and follows package defaults; all supported items are visible by default. Both actions update an open setup dialog immediately and can restore controls even when every optional button in a region is hidden. **Send** is not configurable and never appears in setup. Right-clicking Send keeps the native browser menu, but focusing **Send** and pressing `Shift+F10` or the Context Menu key opens the complete grouped visibility list, so keyboard users always have a recovery path even after every optional control is hidden.

Visibility is user-global in the private Web UI settings file and is mirrored to browser storage for immediate and offline startup. Other open same-origin tabs adopt browser-cache changes immediately; other browser clients adopt the durable setting when they reconcile or reload. A checked setup entry is a preference, not an availability guarantee: showing an item does not install an optional package or override session state, permissions, device layout, or capability gating, so an unavailable control can remain absent.

## Control Deck placement and persistence

Choose **Right**, **Left**, or **Both** under **Controls → Interface → Control Deck placement**. Right is the default. Both keeps separate collapse state and width for each side; drag a section header or focus it and use `Alt+ArrowUp` / `Alt+ArrowDown` to reorder within its assigned side, and `Alt+ArrowLeft` / `Alt+ArrowRight` to move it between sides.

With **Tab placement** set to **Sidebar**, the placement control stays active but **Both** is unavailable. **Right** presents the terminal/tabs rail on the left and the Control Deck on the right; **Left** swaps them. If **Both** was selected before switching to Sidebar, Web UI changes the Control Deck placement to **Right** and saves that valid placement.

When the viewport or active split terminal/file viewer cannot fit the selected desktop columns, Web UI uses one combined Control Deck overlay. This does not change side assignments, desktop collapse state, or saved widths. Close the overlay with its backdrop or `Escape`. Mobile **Edit** / **Done** continues to allow vertical section ordering only.

Control Deck placement, side assignment/order, section open/closed state (any number of sections may be open at once), visibility, side collapse, side widths, terminal placement, terminal-rail width, and the other durable interface preferences are stored in the private Web UI settings file and mirrored to browser storage for offline startup. The right Control Deck width also maintains the older single-panel compatibility value; the left width never replaces it. Concurrent tabs reconcile named fields so one tab's clean placement change does not erase another tab's pending section move or terminal-rail resize.

## Desktop panel sizing

Every visible desktop side panel has a separator on the edge facing the workspace. This includes the right Control Deck, the Control Deck after choosing **Left**, both independently sized Control Decks after choosing **Both**, and the terminal/tabs rail on either side after choosing **Sidebar**. Drag a separator to resize its panel. Focus it and use the arrow keys for 24-pixel steps, hold `Shift` for 80-pixel steps, or use `Home` and `End` for the allowed minimum and maximum. Arrow direction follows the panel edge: move toward the outside to widen the panel.

Panel widths are limited by the available desktop workspace so the main transcript retains usable space. Left and right Control Deck widths and the terminal-rail width are cached and saved independently in the user-scoped interface layout, then restored after reloads. Resize handles are hidden for collapsed panels and in mobile, tablet, overlay, and embedded layouts.

### Backup, restore, and downgrade rollback

Before downgrading, stop the Web UI and copy `~/.pi/webui/settings.json`, `~/.config/pi-webui/workspaces.json` (if present), and the sidebar store files under `~/.pi/agent/webui/` (or `PI_CODING_AGENT_DIR/webui/`) to a safe local backup. An older package treats the newer two-sided Control Deck layout as unknown and may replace it with defaults on its next layout write. Retained browser compatibility values provide a usable right-only fallback but do not protect server-side left/right assignments.

When downgrading to a release without shared sidebar sync, browsers fall back to their earlier browser-local sidebar records, which this release leaves intact when syncing. Pins, settlement edits, and workspace snapshots created while on the newer release are not mirrored back to those older browser records. Older clients read only v1 named workspaces with 1 to 30 open tabs; saved-only unsettled rows do not count toward that limit, and older clients cannot see **Automatic draft**, saved-only unsettled rows, pins, zero-tab workspaces, or named workspaces with more than 30 open tabs. If a future Web UI release writes a newer sidebar store schema that this build does not understand, Web UI leaves that file untouched and enters read-only sidebar mode rather than overwriting it.

To restore: stop the Web UI, re-upgrade to a version that supports the two-sided Control Deck and shared sidebar store, replace the backed-up files using the same owner and private permissions, then start the Web UI. Do not restore or edit these files while tabs are active.

## Subagent observability

The **Subagents** panel accepts managed `pi-subagents` and workflow runs plus cooperating SDK, Pi RPC, JSON, print, interactive/tmux, schedule, gate, and custom launchers. It groups exact parent-session matches with their WebUI terminal and places unmatched registered runs under **External agents**. A model-less `pi-subagents` workflow controller renders as a collapsible run header; its model-powered children remain normal rows inside that section. The workflow controller is count-neutral, so totals report agents rather than orchestration processes. Counts include retained instances that became terminal during the current server run; the status line separately reports running and stale instances. Gate history refers to its child and does not add another count.

At server start or restart, only queued or running agents reconnect from prior state. Pre-existing stale, lost, done, failed, and cancelled rows are not loaded into terminal groups or **External agents**. A run that becomes stale, lost, or terminal after the current server starts remains visible for inspection and normal clearing.

The **Agent models** editor stores ordered model and thinking defaults for the eight built-in roles. User defaults apply unless the active project has its own saved values. The active Pi tab loads one immutable snapshot on startup or reload. Saving changes does not affect that tab until you select **Reload active tab**.

For `subagent` and `subagent_gate` calls, WebUI fills an omitted model from the matching role slot. Role occurrence counts are independent, so the first reviewer uses reviewer slot 1 even if a worker appears earlier in the same task list. Counted tasks with different same-role slots are not collapsed into one model; use separate task entries. For `workflowScript`, WebUI wraps the supplied script with a local `runs` adapter that applies the same defaults to `runs.run` and `runs.all` children without editing individual call sites.

An explicit reviewer model and terminal thinking suffix must exactly match that occurrence's configured slot. A mismatch is blocked before the structured tool executes and reports the occurrence, expected model, requested model, and correction. WebUI does not silently replace it. Retry with the reported model, or omit the model to use the slot default. Explicit models for non-reviewer roles retain their existing behavior.

Only after you explicitly authorize the exact reviewer occurrence and requested model may Pi call `approve_subagent_model_deviation`. The tool opens an interactive confirmation naming that occurrence and model; rejection or unavailable UI creates no permit. Its reason is trimmed and kept in the local helper state. A permit expires after two minutes, admits one matching mismatch, and is then removed. The active tab retains at most eight unused permits. Permits are tied to the tab's immutable launch-slot snapshot and helper generation, so a reload, session replacement, changed snapshot, or snapshot-read failure invalidates them. Until a failed snapshot load succeeds on reload, WebUI blocks reviewer-bearing structured launches and opaque workflow scripts while continuing to allow non-reviewer direct launches.

A permit embedded into a workflow wrapper is leased to that one workflow and removed from helper memory immediately. Leasing spends the permit even if the workflow never uses it or later fails. Direct admission likewise spends a matching permit before downstream execution; a downstream failure does not restore it. In either case, you must explicitly authorize a replacement permit when needed.

This admission check is WebUI-local. Launch paths that bypass the helper are not covered. A `runs.all` mismatch is rejected before any child in that call starts, but a later mismatch in sequential workflow code cannot undo an earlier `runs.run` child. Exact configured model strings are used rather than fuzzy upstream model resolution. Native provider fallback can still change the final runtime model after an admitted launch later fails.

Use the WebUI wrapper when launching Pi subprocesses that should be visible:

```bash
pi-webui agent run --launcher rpc -- pi --mode rpc --no-session
pi-webui agent run --launcher json -- pi --mode json -p --no-session "Review this change"
pi-webui agent run --launcher print -- pi -p --no-session "Review this change"
```

The command prints its resolved registration port and scope. If WebUI uses a non-default port, pass the same value with `--port <webui-port>` or set `PI_WEBUI_PORT`; the CLI does not discover running WebUI processes or scopes automatically.

Attach a persisted independent session read-only with:

```bash
pi-webui agent attach --session <session-id-or-session-file> --name "Independent review"
```

Unwrapped SDK sessions and independently started Pi/tmux processes are intentionally invisible: Pi has no safe universal parent-child discovery, and WebUI does not scan processes or tmux panes. Use the supplied tracking adapter, wrapper, reporter integration, or explicit attach. An attached session without live heartbeat evidence is shown as stale rather than assumed running.

Output quality depends on the source. Session and structured-event sources can provide a transcript; print mode provides only bounded plain output; metadata-only registrations truthfully report that output is unavailable. Controls are owner-declared: unsupported cancel, refresh, copy, and dismissal actions are hidden.

Tracked subagent output can open in the normal non-blocking overlay or in a dedicated **Subagent** terminal tab. Both views are read-only. Closing a projected terminal tab only closes that view; it does not stop or interrupt the child run.

Each tracked row can show exactly six telemetry cards: PI, measured token speed, context, model, effort, and input/output tokens from a bounded recent session scan. Unavailable or legacy evidence remains `—` or `unknown` rather than being estimated.

**Clear finished** and **Auto-Clear** can hide terminal external-agent projections from WebUI. Stale or lost sessions added with `pi-webui agent attach` remain visible for inspection and provide a row-level **Detach persisted session from WebUI** action. Clearing or detaching does not delete or modify the producer-owned registry record, output artifact, process, or session; those remain subject to their normal private retention policy.

Registry state uses the WebUI state directory (`$XDG_STATE_HOME/pi-webui/`, or `~/.local/state/pi-webui/`) and is private to the local user and WebUI scope. Do not expose WebUI directly to an untrusted network or manually edit registry files while runs are active. Browser requests use opaque output identifiers and cannot select host paths.

Troubleshooting:

- Keep the same WebUI port and Pi agent configuration directory across a restart so active registered runs reconnect to the same scope. For a non-default port, pass `--port` to every `pi-webui agent` command or set `PI_WEBUI_PORT`.
- A **stale** row has missed heartbeat evidence; **lost** means the longer loss threshold elapsed without an explicit terminal event. Neither means success.
- If an expected independent run is absent, confirm it used a wrapper/tracking adapter or attach it explicitly; process discovery is intentionally unavailable.
- If output says unavailable, the producer registered metadata but no bounded output source. Restarting the browser cannot reconstruct evidence the producer never registered.

## Agent conversation viewer

Direct `pi-intercom` messages and native subagent-supervisor coordination appear as conversation tags beneath the composer for the active tab. Each tag represents one direct two-agent conversation. On desktop, the strip starts at the right edge and extends toward the middle, using up to half of the prompt row. Each direct tag is width-bounded. WebUI measures complete tags and replaces those that do not fit with a `+X` disclosure. The disclosure opens a bounded, keyboard-accessible list above the composer. Narrow layouts give the strip the full row and keep 44-pixel touch targets. Long names visually truncate only when one name exceeds its available space, while complete conversation names remain exposed through accessible labels and tooltips. Select a conversation to open a large, read-only chat dialog; keyboard focus remains inside the dialog until it closes and then returns to the originating tag or disclosure.

Generic `intercom` tool calls, paired results, and incoming `intercom_message` records are omitted from the normal main-output transcript. Mixed assistant records keep their unrelated text and tool activity. The viewer reads the original persisted records through its separate sanitized endpoint, so removing transport cards from the main output does not remove messages from the conversation dialog.

The viewer reconstructs conversations from the active branch of the persisted Pi session, so supported history returns after a browser or WebUI restart. Compacted or bounded-away history may be marked unavailable. While the dialog is open, WebUI periodically checks for new persisted messages; tab changes and rapid selections discard stale responses.

Only participant names or IDs, message text, ordering time, and truncation notices are displayed. Attachments, tool calls and results, thinking, stdout/stderr, filesystem paths, raw session records, and automated subagent control/result relays are excluded. The initial view is limited to 32 conversations, 200 displayed messages per conversation, and bounded message/response sizes.

If an expected tag is absent, confirm that the agents used direct Intercom or native supervisor coordination in the active session branch. Generic child output and independent process logs do not become conversations.

## Guided Git launcher

Install `@firstpick/pi-extension-git-guided-workflow` to make `/git-guided-workflow` the preferred launcher in both Pi's terminal interface and WebUI. In WebUI, typing the command or selecting the Guided Git action requests the browser workflow for the originating tab. Only the browser client that sent the command consumes the live activation. The request is one-shot: a disconnected browser can miss it, but WebUI will not replay it later and unexpectedly restart Git work.

From a draft, the Guided Git button starts a thread without submitting your text. If you switch away while it starts, select the new thread and open Guided Git there.

Browser generation accepts only RPC-capable extension provenance for `/git-staged-msg`, `/git-branch-name`, and `/pr`. A separately installed same-named prompt template is not a fallback for the native path.

Publishing a repository with no remote requires GitHub CLI (`gh`) to be installed and authenticated. Guided Git derives the GitHub repository name from the local Git root directory, asks you to choose **Public** or **Private** from a dropdown, then shows a final confirmation before it creates the repository, adds `origin`, and pushes. No visibility is preselected. The command uses your system Git and GitHub CLI configuration.

The launcher refuses immediately while the originating tab is running, compacting context, or has pending messages; it does not queue Guided Git for later. If the command does not open the workflow, confirm that the tab is idle, has no queued messages, and lists `/git-guided-workflow`, `/git-staged-msg`, `/git-branch-name`, and `/pr` as extension commands. Restart or reload the Pi tab after installing or updating the extension. Retrying after an uncertain activation is a manual decision; WebUI does not retry it automatically.

## Guided Git generation profiles

Open **Common Pi Options → Guided Git Setup** or run `/git-workflow-setup` before using generated commit messages, branch names, or pull-request text. Choose the required primary model and its reasoning effort. You may also choose a different fallback model and a separate supported effort, or leave **No fallback** selected. The effort lists follow the capabilities reported for each selected model. Before enabling fallback, account for its privacy and cost impact: large commit diffs use multiple model requests, and a fallback attempt sends the complete staged evidence again to the configured fallback provider.

An empty or whitespace-only commit message shows the primary Git-writing model and reasoning effort. Press **Enter** or select **Generate commit message** to review the result before committing. With one eligible staged file, **Use file summary** fills in a suggested message without calling a model. Entering your own text enables **Commit input**.

A configured fallback is a strict one-retry policy: Guided Git lets the primary model finish its own retry lifecycle, then makes at most one fallback attempt after a final primary model-generation failure. The workflow output identifies the primary and configured fallback at startup and reports when generation continues with the fallback. For a commit diff at the extension’s 16 MiB ceiling, one attempt can use up to 35 requests; chunk-summary formatting does not trigger retries. Fallback can repeat the full attempt, for up to 70 requests across both providers. If safe commit text lacks a summary and typed change list, the native extension can use its final-request allowance for one presentation rewrite with the same model. A failed optional rewrite keeps the original safe text for editing and does not trigger provider fallback. Fallback status is restored when you return to the tab or its live event connection reconnects. Generated commit, branch, or PR text is treated as ready only after the correlated attempt finishes successfully. Primary and fallback requests run independently of the parent Pi session, whose active model and reasoning effort remain unchanged throughout.

Fallback applies only to model generation. Request validation failures, staged-content checks, busy-state rejection, user cancellation, Git command failures, and a stopped or failed Pi process do not trigger it. A dead Pi process cannot run the fallback; restart or reload the tab and start a new generation request after addressing the failure.

## Mobile layout

On a phone, tap the current terminal name to open full-screen terminal navigation. Grouped terminals use their title as a dropdown for choosing one terminal or subagent view. Tap **More** to open secondary controls in a full-screen overlay. Git footer **Details** opens full-screen with refresh inside and a top `−` button. Hover-only tooltips stay hidden on touch controls. To reorder the **Control Deck**, tap **Edit**, move sections, then tap **Done**.

At the phone/coarse-pointer breakpoint, the legacy mobile shell collapses terminal navigation and secondary composer controls by default:

- Both legacy mobile and Mobile Experience v2 use a balanced compact scale for text, cards, padding, gaps, and navigation. Interactive controls use the user-selected 40-pixel minimum; safe-area offsets remain intact. Tablet and desktop sizing are unchanged.
- Tap the current terminal summary to open full-screen terminal navigation containing the shared sidebar sections for the top list, **Working**, and **Settled**, along with new-tab choices, the **Workspaces** menu, and its **Close all Threads** command. Long-press a thread or open its menu to Pin, Unpin, Settle, Unsettle, Open/Resume, Rename, or Close, keeping shared choices in sync with desktop and other authorized devices.
- In Mobile Experience v2 **Sessions**, the same shared sections and touch actions appear alongside search. When a search filter is active, group actions apply only to the visible matching threads. Selecting a subagent view leaves **Sessions** and opens its output in **Chat**. The full **Resume** picker remains available separately, capped at 200 entries.
- On mobile, a regular or subagent terminal-group title is a dropdown button. Open it to reveal the group list, then choose an individual terminal or subagent view. Desktop group-title clicks keep switching directly to the active group member.
- Close full-screen terminal navigation with the summary button, `Escape`, or by choosing a terminal.
- Git footer **Details** opens as a full-screen legacy-mobile overlay. Refresh is available only inside the expanded overlay; use the top `−` button or `Escape` to minimize it. The overlay packs content at the top in two labelled grids: session metrics, then workspace, Git, and runtime metadata. Odd or long cards span both columns. Desktop refresh behavior is unchanged.
- The compact composer keeps the prompt, attachment, Send, and applicable Abort, Follow-up, and Steer controls immediately available.
- Todo progress uses one overflow-safe summary line while collapsed. Tap the line to expand the goal, progress bar, checklist, and footer; native keyboard and screen-reader disclosure behavior remains available.
- Tap **More** to open grouped session, workspace, command, workflow, context, and mode controls in a full-screen legacy-mobile overlay. Use the accessible top-right `−` control or `Escape` to minimize it and return focus to **More**.
- Control Deck section reordering is always enabled on desktop: drag a section header or use `Alt+ArrowUp` / `Alt+ArrowDown`. Mobile keeps the transient **Edit** / **Done** mode so normal touch scrolling and section toggling stay protected; the resulting order continues to use the existing durable layout preference.
- Opening the software keyboard hides secondary disclosure chrome while retaining prompt entry and applicable primary run controls.
- Touch pointers do not schedule hover-only tooltips or reveal latched CSS hover hints. Fine-pointer hover and keyboard-focus help remain available where supported.
- Tablet layout, desktop tab placement, stored composer ordering, and command behavior are unchanged.

The optional Mobile Experience v2 shell remains separately controlled by its existing preview setting and is not changed by this legacy mobile layout. Tablet adaptation is independently opt-in at medium widths with `?tabletShell=v2`; use `?tabletShell=legacy` for immediate rollback without changing the phone preview flag.

For recovery, add `shell=classic` to the address, for example `http://127.0.0.1:31415/?shell=classic`. It bypasses phone and tablet previews for that page, including after resizing. Remove it to restore your saved choices; it does not reset your layout or sessions.

## Git panel

The side-panel **Git** section groups repositories represented by open terminal tabs. Expanding a repository refreshes stale status after a five-minute cache window; live filesystem updates use server-sent events (SSE) to invalidate visible results without periodic Git polling. The context menu provides refresh, stage/unstage, and confirmed discard/delete actions. History shows the latest 30 commits and opens bounded read-only commit diffs.

In **Git Changes**, the file count includes each path once. A path can appear in several groups, including incoming, staged and unstaged changes. The list and diffs use the same order within each group. Filenames sort without regard to case, with `file2.js` before `file10.js`. The full path breaks ties. Each entry opens the matching diff. Select a file header to fold or expand it. File actions stay with that header as you scroll.

On narrower screens, the file count opens the list above the diff. Choosing an entry closes the list. On phones, removed lines appear above their replacements, marked with `-` and `+`. The summary shows nonzero counts. Expand **Fetch details** when available to check the last fetch.

## Themes

Use **Controls → Interface → Theme** to choose a theme.

Update WebUI and `@firstpick/pi-themes-bundle` together when moving to Pi 1.2. The updated bundle keeps native palettes valid under Pi's stricter theme checks, while WebUI retains the Catppuccin Mocha and Matrix background images.

### Custom themes

**Customize…** opens a visual editor for Pi's exact 51 required theme tokens, optional colors, variables, and advanced JSON. Valid changes preview immediately. Invalid or incomplete edits remain editable but cannot replace the last valid preview or be saved.

Choose **This project** to save under `.pi/themes/` in a trusted project, or **Global themes** to save under `~/.pi/agent/themes/`. Previewing or saving does not select the theme or mutate Pi/browser settings, and overwriting an existing theme requires confirmation. To activate a newly saved theme in Pi TUI, run `/reload` or restart Pi, then choose it with `/theme`.

## App runners

The runner menu detects common project commands and scripts. If it finds none, select **Configure runners** in **Project → Runners**. You can also configure runners under **Settings → System**. Projects may add `.pi-webui-runners.json` for custom runners and extra script-search folders.

Search folders must stay inside the project, cannot use `..`, and are scanned only one level deep. Invalid or missing folders are shown as diagnostics instead of being scanned.

## Remote access

Web UI listens on localhost by default. Do not expose it directly to an untrusted network.

Use `@firstpick/pi-package-remote-webui` for trusted-LAN access, QR connection details, and PIN protection. When LAN access is open, the same control toggles to "Close for network". Close LAN access when finished. PIN protection is a trusted-network convenience, not hardened multi-user authentication. Authorized remote clients share the active workspace's sidebar pins, settlement, and workspace save, load, and delete actions; localhost-only actions such as deleting saved session files, package updates, and opening local editors remain restricted to localhost.

### Allowed host names

Every API request is checked before it runs. Web UI accepts a request only when its HTTP `Host` header names one of these:

- a loopback address: `localhost`, any `127.x.x.x` address, or `[::1]`, on any port;
- the address given with `--host` or `PI_WEBUI_HOST`, unless it is a wildcard such as `0.0.0.0` or `::`;
- while LAN access is open (or Web UI listens on a wildcard address), the computer's own IPv4 and IPv6 network addresses;
- names you add with `--allowed-host` or `PI_WEBUI_ALLOWED_HOSTS`.

This protects the local server from DNS-rebinding pages that try to reach it under a foreign name. A rejected request gets HTTP 403 with the rejected `Host` value and a hint to use `--allowed-host`.

Allowed-host entries are case-insensitive, and a trailing dot is ignored. A bare name such as `pi.example.com` matches any port. `pi.example.com:8443`, `pi.example.com:80`, and `pi.example.com:443` match only that exact port. Write IPv6 addresses in brackets, for example `[2001:db8::1]:31415`. Wildcards, URLs, and paths are not accepted: an invalid entry stops startup with an error that names the bad value.

`/webui-start` passes its environment to the server, so set `PI_WEBUI_ALLOWED_HOSTS` before starting Pi when you launch Web UI from Pi.

### Browser and reverse-proxy rules

- When a browser sends an `Origin` header, its host name and port must match the `Host` header. The scheme is not compared, so a proxy that serves `https://pi.example.com` and forwards plain HTTP to Web UI works.
- Changes from a browser (any method other than GET or HEAD) must come from the same origin. Requests marked `Sec-Fetch-Site: same-site` or `cross-site` are rejected.
- Request bodies must be JSON (`Content-Type: application/json`). Requests without a body, such as a plain `POST` to shut down or open the network, need no content type.
- `X-Forwarded-Host`, `X-Forwarded-Proto`, and `Forwarded` headers are ignored for these checks. Configure your proxy to pass the public host name through unchanged (for nginx, `proxy_set_header Host $host;`) and add that name with `--allowed-host`.
- Allowing a host name does not bypass localhost-only actions or the remote PIN. Those still depend on the real client address.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Open the command palette |
| `Ctrl/Cmd+L` | Open the model selector |
| `Ctrl/Cmd+P` | Cycle models |
| `Shift+Tab` | Cycle thinking effort |
| `Ctrl/Cmd+T` | Toggle thinking visibility |
| `Ctrl/Cmd+O` | Expand or collapse tool output |
| `Alt+Enter` | Queue a follow-up |
| `Alt+Up` | Restore the latest queued prompt |
| Hold `Esc` | Abort active work |
| `Ctrl/Cmd+F` | Search the active file, transcript, or subagent output stream; all matches are highlighted |
| `Alt+ArrowUp` / `Alt+ArrowDown` on a Control Deck section | Reorder among visible sections assigned to the same side |
| `Alt+ArrowLeft` / `Alt+ArrowRight` on a Control Deck section | Move the section between sides when desktop **Both** is active |

## Troubleshooting

- If the browser shows `Host "…" is not allowed for Pi Web UI API requests`, you are using a name Web UI does not know. Start it with `--allowed-host <that name>` or add the name to `PI_WEBUI_ALLOWED_HOSTS`. Check that your reverse proxy keeps the original `Host` header.
- A "needs an open Pi conversation" message means a draft tried an action that requires a running conversation. Send the draft first, then retry.
- Use `/webui-status detailed` when the browser cannot reconnect or a tab looks stale.
- Keep the same port and Pi configuration location when restarting for session continuity.
- Explicitly stop managed tabs before disabling continuity or removing private runtime files.
- Use **Recheck** after fixing an optional-package or settings problem.
- If a summary model is unavailable, sign in or choose another model in `/summary-setup`. **Suggest with AI** reports the same problem; you can still type a title.
- If **Delete session…** reports that the conversation changed, it was written to, reopened or given new work after you confirmed. Nothing was deleted. Review it and try again.
- If a delete reports that the thread stopped but the file remains, the conversation is back in **Settled**. Check the folder permissions or system trash, then retry.
- If a sidebar notice says storage is read-only, ordinary threads still work while pins, settlement, and workspace switching are disabled. Check permissions and free space in `~/.pi/agent/webui/` (or `PI_CODING_AGENT_DIR/webui/`), or stop Web UI before inspecting or moving a corrupt sidebar store file.
- If a sidebar conflict notice appears, another browser or tab changed that thread first. Review its updated state and choose **Retry** if you still want your change. If a close or delete reports a partial metadata failure, use the offered metadata retry action instead of repeating the stop or delete.
- If an unsaved workspace disappeared after switching, open **Load workspace** and check **Automatic draft**. Saved conversations that are no longer part of a workspace stay reachable in **Settled** and the full Resume picker.
- If the composer stays disabled on load or reconnect, wait for initial tabs to finish loading; if startup fails, choose **Retry loading** or **Retry connection**.
- If the page instead stops before the interface loads and shows **Pi Web UI could not load correctly**, the browser could not start the web interface itself (distinct from **Retry loading** or **Retry connection** after startup). Use **Copy troubleshooting report** to copy the report (check it for private details before sharing), **Reload page** to try again, or **Try Classic layout** to reopen the page with Classic layout without changing your saved layout preference.
- If compact mode is confusing, return to Normal under Output processing.
- OpenAI-compatible local providers such as LM Studio may return reasoning as literal `<think>…</think>` text. Web UI separates the outer tagged region into the Thinking card and preserves balanced literal tag examples inside it. If raw tags still appear, verify that the response starts with an opening `<think>` tag and includes its matching outer close.
- If the Subagents section labels a child **recovered active**, Pi has authoritative evidence that the child is active but cannot yet map it to a controllable run. You can click the row to open a read-only metadata view; it explains that detailed live output remains unavailable until Pi observes the run locator. Cancel, dismiss, and automatic restored-terminal materialization remain unavailable for that provisional row. An “active children omitted upstream” count means the upstream bounded snapshot knows about more active children than it can describe individually.

## Compatibility and limitations

- Subagent recovery snapshots are bounded. Omitted children are reported as an aggregate and appear individually only after a later snapshot includes enough public metadata; private child prompts and paths are never exposed by the overview.
- App runners stop during Web UI restart and must be started again.
- An operating-system restart cannot resume the same in-progress model request.
- Some native Pi commands have browser-specific behavior or remain terminal-only.
- Shared sidebar pins, placement, and workspace sync apply to persistent Pi sessions on one Web UI server. They do not synchronize across separate Web UI servers, separate Pi profiles, or different `--session-dir` roots, and they are unavailable with **OMP** or `--no-session`.
- Unsent drafts, composer text, draft titles and pins, scroll position, section collapse state, and ordinary thread selection stay local to each browser; sidebar sync does not share them. Workspace save and load still share and restore the saved active thread across connected browsers, and workspace requests may send only boolean local-draft presence or dirty flags.
- Older Web UI clients read only v1 named workspaces with 1 to 30 open tabs; saved-only unsettled rows do not count toward that limit, and older clients cannot see **Automatic draft**, saved-only unsettled rows, pins, zero-tab workspaces, or named workspaces with more than 30 open tabs.
- Live tab order is not restored after a non-preserving shutdown such as `SIGINT`, a crash, or explicit shutdown; saved threads keep their pins and placement without auto-launching.
- Session deletion is coordinated only within one Web UI server. Another process writing the same session file can still race with it.
- Remote clients have fewer package-management and local-file actions than localhost clients.
