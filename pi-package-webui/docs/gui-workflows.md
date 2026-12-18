# Pi Web UI workflows

## Workflows found

These routes come from project guides, GUI controls and test definitions. Some require optional features or local access. Only the tested section records review results.

<details>
<summary>Thread creation and drafts</summary>

- Choose New thread, pick a recent folder and send the first prompt there.
- Filter New thread choices and use the arrow keys and Enter to start a draft.
- Open the folder menu and press Escape to return without creating a thread.
- Open Workspace on a draft and change its destination without sending.
- Select a folder and refresh the empty draft to recover the folder choice.
- Type a prompt, switch threads and reopen Draft to finish sending it.
- Reload an unsent draft and submit it once, even after a repeated Enter.
- Open Discard draft and cancel to preserve the message.
- Choose Discard draft and confirm removal of just that browser draft.
- Choose No project and send a prompt in a new conversation directory.
- Send a first prompt, switch to another draft and edit it while the first starts.
- Correct a restored prompt after a failed send and retry in the existing thread.
- Choose More → New session and confirm to start fresh while keeping the old thread.

</details>

<details>
<summary>Folder picker</summary>

- Open Browse, filter folders by name and choose a matching directory.
- Clear a mistaken search and scroll through all available folders.
- Open a direct path, correct an unavailable location and choose the valid folder.
- Enter a folder name, create it and select it for the draft.
- Pin a folder, reopen the picker and jump to that location.
- Remove a pin and browse to the underlying folder without deleting it.
- Cancel a pending folder load and reopen the picker on a different location.
- On Windows, go up from a drive root to This PC and choose a different drive.
- Try an invalid folder name, correct it and create the directory.

</details>

<details>
<summary>Sidebar and saved sessions</summary>

- Expand Settled and scroll through older saved conversations without starting them.
- Choose Show more saved sessions and resume a conversation beyond the first batch.
- Expand Working and Settled and scroll each list independently.
- Retry a failed history load and open a recovered session.
- Open a saved conversation and switch elsewhere before it finishes loading.
- Settle an idle thread and reopen it with its unsent text intact.
- Open a saved row’s menu and choose Unsettle to move it up without starting it.
- Pin a saved thread and reload to see its position.
- Unpin a settled conversation and expand Settled to find it again.
- Focus a row, press Shift+F10 and use the keyboard to choose an action.
- Open a row menu and scroll the list to dismiss it without switching.
- Reopen a thread woken by a pending decision and answer the request.
- Refresh the sidebar after a conflicting change and retry the intended edit.
- Scroll away from the focused row and refresh to return to the saved list position.

</details>

<details>
<summary>Titles and groups</summary>

- Open Rename, correct a blank title and save a valid name.
- Request a suggested title, edit it and save the result.
- Request a title suggestion and choose Restore my title to keep the original.
- Drag a live thread onto another and choose a member of the new group.
- Drag a thread into an existing group and open it there.
- Open a group menu and pin or settle its eligible members together.
- Choose Close on a group in one section and confirm which members to close.
- Reveal the folder shortcut on a thread and choose + Thread to reuse its directory.
- Request a suggested title, close the editor and rename the thread manually.

</details>

<details>
<summary>Closing and recovery</summary>

- Open a busy thread’s menu, choose Stop run and type a new prompt in the same terminal.
- Close an idle terminal and choose Undo to restore its pin and placement.
- Close the last terminal and type a draft in the blank conversation.
- Try closing a busy thread and cancel when shown what would stop.
- Confirm closing a busy thread and resume its saved history from Settled.
- Open Workspaces, choose Close all Threads and confirm the active-work warning.
- Open Delete session and cancel to return to the same row.
- On localhost, confirm deletion of a disposable saved session and revisit its project files.
- Retry just the metadata after a partial close and reopen the sidebar.

</details>

<details>
<summary>Saved workspaces</summary>

- Open Workspaces, choose Save workspace, name the current set of threads and save it.
- Change the open threads, save under the same name and confirm replacement.
- Open Workspaces, choose Load workspace and select a named save to restore the active thread.
- Choose a different workspace and cancel the switch to keep current work.
- Switch away with unsaved changes and load Automatic draft to recover them.
- Save a workspace containing only drafts and reload it without starting Pi.
- Leave text in a settled terminal and switch workspaces and back to recover it.
- Open Load workspace and delete a named save while keeping the conversations.

</details>

<details>
<summary>Multiple views</summary>

- Open a thread link, select a different thread and refresh to retain the new selection.
- Select different threads in two browser tabs and refresh both independently.
- Pin a thread in one browser and return to another to see the shared placement.
- Open a thread in split view and type independent drafts in both panes.
- Refresh a split and resume editing both drafts.
- Close the right pane and reopen its thread from the sidebar.
- Narrow a split window and widen it to resume the right-hand draft.
- Drag the sidebar edge and reload to restore the width.
- Resize the sidebar and double-click its divider to restore the default.

</details>

<details>
<summary>Composer</summary>

- Type a prompt and press Enter to submit it.
- Use Shift+Enter to add lines and send the text as one message.
- Press Up in an empty composer, edit a recalled prompt and resend it.
- Browse prompt history and press Down past the newest entry to restore the draft.
- Type a slash-command fragment, select a suggestion and submit the command.
- Type a partial path and accept its completion without sending.
- Enter a shell command with `!` or `!!` and submit it to inspect its output.
- Type a long draft and scroll inside the composer to revise an earlier line.

</details>

<details>
<summary>Attachments</summary>

- Choose files in a running thread and send them with a prompt.
- Drop files onto the composer, remove an unwanted file and send the rest.
- Paste a large block of text, edit the generated attachment and save it.
- Cancel an attachment edit and decline to discard the changes to continue editing.
- Confirm discarding changes and reopen the saved attachment.
- Open an image thumbnail and dismiss its full-size preview.
- Reselect the original files for restored attachment placeholders and send them.
- Replace an oversized attachment and retry with a smaller file.

</details>

<details>
<summary>Running prompts and queues</summary>

- Enter a correction during a run and choose Steer to guide it.
- Write a follow-up and press Alt+Enter to queue it for later.
- Switch the busy-send behavior and submit a prompt using the new choice.
- Use Alt+Up to recall a queued prompt and edit it in the composer.
- Edit a queued follow-up and press Ctrl/Cmd+Enter to save it.
- Change a queued message and press Escape to restore the original text.
- Open Queue and reorder pending follow-ups by dragging a handle or using the arrow controls.
- Select a queued follow-up and remove it before delivery.
- Start a request and hold Escape to stop it.
- Send a prompt and release Abort before the hold completes to keep it running.
- Open the context controls and compact the conversation manually.
- Open Session details and change automatic compaction for this thread.

</details>

<details>
<summary>Prompt lists and commands</summary>

- Create a prompt list, enter a starting prompt and add follow-ups before saving.
- Load a saved list, remove a follow-up and save the edit.
- Expand Prompt lists, use the folder icon, select a saved sequence and run it.
- Delete a saved prompt list and use Undo to restore it.
- Run `/export` and open the exported session in the browser.
- Open Summary Setup, select a model and save the summary preferences.
- Choose Summary on an inactive thread and close the result without switching threads.
- Run `/summary refresh` and reopen the summary to read the updated version.
- Enter `/summary workspace` and submit it to compare the available summaries.
- Type a side question and choose BTW to ask it outside the main conversation.
- Ask a side question and choose Transfer Context to bring the answer into the main thread.
- Open the BTW widget and choose Summarize & Steer to pass on a shorter version.

</details>

<details>
<summary>Transcript</summary>

- Search the transcript with Ctrl/Cmd+F and step through matches in both directions.
- Scroll up during streaming and jump back to the latest output.
- Scroll past the prompt and activate its sticky heading to return to it.
- Scroll to an earlier answer and copy its text or a code block.
- Expand the source for a Mermaid diagram and copy its definition.
- Open an inline image and dismiss the preview with Escape.
- Expand a tool result and toggle all tool output with Ctrl/Cmd+O.
- Open a thinking block and use Ctrl/Cmd+T to hide reasoning.
- Apply Compact output in System and submit a request to read the reduced live output.

</details>

<details>
<summary>Quotes and feedback</summary>

- Choose Reply on a completed answer, add a question and send both together.
- Select a passage, choose Cite and save a comment without sending.
- Edit a citation comment and press Ctrl/Cmd+Enter to send the quoted prompt.
- Select a quote chip and scroll through the original passage in context.
- Delete a quote chip and send the remaining text.
- Open Feedback on a reply or tool result and select a reaction.
- Reopen the reaction and select it again to remove it.
- Choose Avoid this and add a note explaining the correction.
- Save feedback, switch threads and return to the original tray.
- During a run, select a reaction and send it as a steer or follow-up without sending the draft.
- While idle, select a reaction and choose Send & create LEARNING.
- Add feedback to several results and clear the tray without sending.

</details>

<details>
<summary>Forks and branches</summary>

- Fork from a completed reply and continue in the new thread without later turns.
- Run `/fork`, filter earlier user prompts and edit the selected prompt before sending.
- Choose Edit & retry, revise the prompt and choose Fork only to leave it unsent.
- Revise a previous message and choose Fork & run to start the new branch.
- Start revising a prompt and cancel to keep the original branch.
- Open `/clone` and confirm duplication of the current session position.
- Search `/tree` for a node and switch to that branch.
- Enable Summarize abandoned branch and select a destination in the tree.
- Navigate to an earlier node, reopen the tree and return to a later branch.

</details>

<details>
<summary>Dialogs and decisions</summary>

- Edit an extension’s prefilled answer and submit the revised text.
- Edit multiple lines in an extension dialog and cancel without submitting.
- Return to an unanswered request after reconnecting and answer it once.
- Choose Other in a questionnaire and submit a custom response.
- Open a workflow script preview and search the source for a specific step.
- Toggle line wrapping in the preview and copy the source.

</details>

<details>
<summary>Models and reasoning</summary>

- Open the footer Model picker and select a model for the active thread.
- Search the full `/model` catalog by provider and choose a matching model.
- Pick a model on a draft and send its first prompt with that selection.
- Open an empty scoped picker and browse all models to recover a choice.
- Open the Model context menu and switch between simple and advanced shortcuts.
- Drag a shortcut into a new position and cycle models with Ctrl/Cmd+P.
- Change effort during a run and submit the next prompt with the pending effort.
- Open WebUI defaults, set the model and effort and create a new thread.
- Enable a sampling override, edit the value and apply it to the current session.
- Choose a supported Codex speed and send a prompt on that session branch.
- Reset the session’s sampling overrides and reload its inherited settings.

</details>

<details>
<summary>Resource scopes</summary>

- Open `/scoped-models`, choose Global or Project and save a filtered selection.
- Select a provider’s visible models and reorder them in Cycle order.
- Enter model patterns and switch to the checklist to inspect the resolved selection.
- Choose Inherit Global and save to clear the project override.
- Close an edited scope and decline to discard the unsaved choices.
- Attempt to save conflicting model settings and refresh the editor to see the saved list.
- Filter Tools or Skills and toggle a resource for the current session.
- Select an exact model in Setup and change its defaults without switching the active model.
- Set a global resource override and restore inherited defaults.
- Open hidden skill tags with +X, choose a skill and save edits.
- Filter `/append-system` locally, choose a prompt and restart the active thread to apply it.
- Save an append-system prompt and defer restarting until a later reload.
- Open `/append-system` and restore Pi’s default discovery.

</details>

<details>
<summary>Voice</summary>

- Enable Natural Conversation and use the voice chip to pause and resume listening.
- Open Conversation voice and choose a voice for current and future speech.
- Start voice mode and use End to stop the conversation loop.

</details>

<details>
<summary>Files and folders</summary>

- Expand a folder and scroll the file tree to open a nested text file.
- Focus the tree and use arrow keys to expand a folder and select a child.
- Search by name and open a matching file or directory.
- Clear a mistaken search and select the intended result.
- Refresh the tree and reopen a file changed outside the viewer.
- Choose New file, enter a relative path and create the file.
- Open a folder’s menu and create a subfolder inside it.
- Correct an invalid name and retry creation.
- Enter a name and cancel creation to keep the tree unchanged.
- Choose Move/Rename and enter a new path for the open file.
- Drag an entry into another folder and expand the destination.
- Move an entry and choose Undo to restore its original path.
- Choose Delete and cancel to keep the file or folder.
- Choose Delete on a disposable entry, confirm and refresh the tree.

</details>

<details>
<summary>File viewer</summary>

- Open the wrong document, switch to the right one and save only that file.
- Edit Markdown, preview it, save and reopen the document.
- Leave an unsaved preview, return to Source and correct the edit before saving.
- Open a raster image and close its preview to return to the file tree.
- Open a file’s menu and choose the local default editor for an unsupported format.
- Edit a file, open another and decline replacement to keep the original edits.
- Switch threads while editing and return to save the correct thread’s buffer.
- In Compact, scroll and select text, open Settings and click Inspector to return to the same position.
- In Source, select the magnifying glass or press Ctrl/Cmd+F, type a query and press Escape on the first match to edit it.
- Search Source with Ctrl/Cmd+F and advance to the next visible match.
- Correct a failed search and press Escape to resume editing the selected match.
- Select text in Source or Preview, add a comment and send the selection to Pi.
- Open Files in a narrow window, expand More and dismiss it without sending the draft.
- Drag the viewer divider and resize the window to recover the preferred width.
- Focus the divider and use the arrow keys to adjust it within the reported limits.
- Type a note, open a project file and return to the unsent message.

</details>

<details>
<summary>Document viewer</summary>

- Open a document card and choose a page thumbnail.
- Zoom or rotate a page and choose Fit to restore the full view.
- Expand the document structure and search comments, headings or revisions.
- Correct a search with no results and open a matching detail.
- Select a page and send its reference to the composer alongside the draft.
- Change page and zoom, visit another panel and return to Documents.
- Open the viewer and scroll through a page taller than the window.
- Open a document and download the original file.
- Close a stale document and reopen its card to request a fresh view.

</details>

<details>
<summary>Git changes</summary>

- Expand a repository, open History and choose a commit to read its diff.
- Open Git Changes and select a file to jump to its diff.
- Fold a file header and expand a different change to compare edits.
- Scroll through a long diff and stage the file from its header.
- Refresh Changes and open the updated file in Source or Preview.
- Open a staged entry’s menu and unstage the file or folder.
- Open repository actions and stage or unstage all changes together.
- Resolve a conflicted file and stage it to mark it resolved.
- Open a file’s Git menu and add the path to .gitignore.
- Choose Discard changes and cancel to keep the working copy.
- Confirm discarding a disposable edit and reopen the diff.
- Choose Delete on an untracked test file and cancel to keep it.

</details>

<details>
<summary>Git integration and recovery</summary>

- Fetch updates and expand incoming changes to inspect the remote diff.
- Expand the incoming diff and pull the changes into the selected repository.
- Copy a pull error and close the dialog to return to Changes.
- Choose Review changes for divergent histories and select merge or rebase.
- Choose an integration worktree and select a branch for the separate thread.
- Stage resolved files and continue the interrupted Git operation.
- Choose Skip where available and confirm moving to the next step.
- Choose Abort and confirm ending the current operation.
- Open Stash and save local changes with or without untracked files.
- Expand a stash patch and apply it while keeping the stash.
- Choose Pop and confirm restoring the files and removing the applied stash.
- Choose Drop on a stash and cancel to keep it available.
- Open Undo & recovery and choose to undo an unpushed commit while keeping its changes.
- Amend the last commit message and confirm the replacement.
- Expand recent HEAD history and scroll to a recovery point.

</details>

<details>
<summary>Branches and repository tools</summary>

- Open the branch picker and select an existing worktree to enter its thread.
- Select a remote branch and open its tracking worktree.
- Name a branch, choose its base and create a worktree.
- Start worktree creation and cancel at the base selection.
- Open advanced branch actions and confirm switching the current checkout.
- Open the worktree list and select an eligible checkout for removal.
- Preview stale worktrees and cancel or confirm pruning.
- Expand Submodules and confirm a recursive update.
- Open Tags, enter a name and message and create an annotated tag.
- Expand Git tools and open Signing to read the diagnostics.

</details>

<details>
<summary>Guided Git and releases</summary>

- Open Commit and Push on a draft and select a changed file to review while the prompt stays unsent.
- Select files, stage them and use the current staged set for the commit.
- Request manual review and approve the staged changes before generation.
- Decline a staged review, correct the files and request a new review.
- Generate a commit message and switch between short and long previews.
- Regenerate a message and choose which version to commit.
- Enter a manual message and commit the staged changes.
- Choose Create PR worktree, review the branch name and select a base.
- Commit a change and confirm a push to the configured remote.
- After a branch push, open Create PR and edit the proposed title and body.
- Open Create PR and confirm creation after reviewing the proposed changes.
- Cancel the guided process and choose Restart to begin again.
- Open Guided Git in a folder without Git and start initialization to review the first commit.
- Start repository publication, choose its visibility and review the confirmation.
- Open Guided Git Setup and configure primary and fallback generation models.
- Open Publish and choose the npm or AUR release workflow.
- Expand a release log, scroll through the command output and close it.
- Open the active release widget and choose Abort to stop the release.

</details>

<details>
<summary>App runners</summary>

- Open Runners and select a detected script to follow its output.
- Scroll back through output and return to the live tail.
- Enter multiline process input with Shift+Enter and send it.
- Focus the runner input and press Enter with no text to send a blank line.
- Enter final input and choose EOF to close the input stream.
- Correct a failed input submission and resend the retained text.
- Choose the number of context lines and transfer output to the agent.
- Open runner output and copy it to the clipboard.
- Type input, switch threads and return to the running process and its draft.
- Open an active runner and choose Stop to end the process.
- Open a completed run and run it again.
- Select a completed output widget and clear it.
- Choose Configure runners, browse discovery folders and add a directory to find runnable commands.
- Remove a discovery path and refresh the detected commands.
- Enter a custom runner’s name, command and arguments and add it to the menu.
- Browse for a script, edit a custom runner and save the new command.
- Select a custom runner and delete its configuration.
- Type a second shell command while the first runs and submit it in the same thread.

</details>

<details>
<summary>Agents and conversations</summary>

- Open Activity → Agents, expand a workflow and inspect a child run.
- Open read-only agent output and refresh it for current progress.
- Search an agent’s output and step through the matches.
- Open agent output and copy it for later reference.
- Open an agent in a terminal tab and close the view without stopping its run.
- Choose a cancellation reason, add a note and confirm stopping one agent.
- Open cancellation and choose Keep running to leave the agent active.
- Select a stale run and detach its saved session from Web UI.
- Open Agents → Panel options and clear finished runs while retaining live ones.
- Enable Auto-Clear in Panel options and reopen Agents after completion to check the list.
- Open Conversations and scroll through earlier agent messages.
- Expand the composer’s conversation tags and choose a conversation to read.
- Switch threads and reopen a conversation from the corresponding thread’s tags.
- Choose an agent model scope, add a role slot and save its model and effort.

</details>

<details>
<summary>Activity and workflows</summary>

- Filter Events by severity and select an older entry to jump to its chat location.
- Open an event’s context menu and switch between Compact and Detailed.
- Choose Tree on a saved tool event and confirm navigation to its branch point.
- Open Todo progress and scroll through the goal and checklist.
- Select a workflow run, choose a phase and inspect an agent’s recent activity.
- Pause a running workflow and resume it.
- Select a replayable run and confirm Replay.
- Select a failed agent and confirm Retry agent for that call.
- Select an active workflow and confirm Abort for its subprocesses.
- Choose a reusable workflow and save it for the project or user.
- Minimize the workflow inspector and restore the current selection.
- Enable Workflow Mode and submit the next task in that thread.
- Open the feature category tag and close the classifier explanation to return to the prompt.
- Expand a running subprocess and scroll back through its output.

</details>

<details>
<summary>Usage and costs</summary>

- Open Codex or Claude usage and request a fresh allowance report.
- Open Provider limits and focus an allowance bar to read the pace and reset time.
- Open the usage dashboard and switch between daily, model and session reports.
- Set a custom range and refresh the cost and cache figures.
- Open Prompt/context and expand the inventory to inspect token estimates.
- Open the usage dashboard and select Command outputs to inspect its breakdown.
- Open calibration controls and choose Calibrate current or Start probe.

</details>

<details>
<summary>Navigation and search</summary>

- Open All tools with Ctrl/Cmd+K, filter by name and run a matching action.
- Pin a tool, reopen the palette and launch it from the pinned list.
- Open Overview, expand a section and follow its shortcut to the full panel.
- Open Attention and select a waiting decision to return to its thread.
- Search Settings for a preference and select the result to focus it without changing it.
- Open a setup dialog from search, close it and use Back and Forward to revisit the setting.
- Focus a control by keyboard, read its hint and dismiss it with Escape.
- Open Overview locally and choose an installed editor from Open in.

</details>

<details>
<summary>Desktop layout</summary>

- Choose a layout preview and reload to return to the saved layout.
- Switch between Classic and Compact with a draft open and return to the draft.
- Open Appearance and move session navigation between the sidebar and top bar.
- Drag the Inspector divider and press Escape mid-drag to cancel the resize.
- Focus a panel divider, adjust it with Shift+Arrow and reload to restore its width.
- In Classic, choose Both and drag a Control Deck section to reorder it.
- Focus a section header and use Alt+Left or Alt+Right to move it between decks.
- Narrow the window, open the combined deck and close the overlay to resume work.
- Right-click an optional control and choose Hide to remove it from the toolbar.
- Focus Send, press Shift+F10 and choose Show all to recover hidden controls.
- Open Control visibility, scroll to a group and restore an individual control.
- Open More in a narrow window and scroll across the tray to reach another action.
- Dismiss the desktop chooser and select a layout on the next visit.

</details>

<details>
<summary>Appearance</summary>

- Search installed themes, choose one and reload to confirm the saved scheme.
- Open Theme mode and choose Auto to follow the system.
- Choose a background image and clear it to restore the theme background.
- Open Customize, change a color and reset the preview without saving.
- Edit advanced theme JSON, correct a validation error and preview the result.
- Name a custom theme, choose a trusted project or global destination and save it.
- Open Git-footer Visibility and choose which footer items to show.

</details>

<details>
<summary>Optional features and accounts</summary>

- Dismiss the migration reminder with Later and reopen it from Features.
- Open a missing companion’s card and copy its manual installation commands.
- Open Features and choose Recheck to refresh companion status.
- Open a companion section and choose Install missing to review the proposed batch.
- Open a partial installation result and retry only the failed packages.
- Disable a configurable companion and reopen its Setup without enabling it.
- Open Accounts and select Provider login to see terminal sign-in guidance.
- Choose Provider logout and cancel the confirmation to keep the account connected.
- Open Connection and select Features when remote access requires a companion.
- With remote access enabled, open Connection and choose Open QR-Code.
- Open System and choose Workflow Permission Setup to inspect allowed actions.
- Open System and choose Safety Guard Setup to inspect protected paths.
- Open an installation conflict and copy the recommended fix for review.

</details>

<details>
<summary>Updates, diagnostics and recovery</summary>

- Open System and select the Pi version to read its release notes.
- Open Settings → System → Updates, inspect the available scopes and press Escape without starting an update.
- On a local test installation, choose an update scope and open Details to inspect command output.
- Return from Details to progress and dismiss a completed result.
- Select Restart or Stop, choose Run and cancel the confirmation.
- Open Help, choose an issue category, component and template, then fill in the details for review.
- Go back from issue review, correct the text and copy the complete issue.
- Copy a startup troubleshooting report and reload the page after a boot failure.
- Choose Try Classic layout after a boot failure and reopen the original address to restore the saved choice.
- Copy the start command from the disconnection screen and retry the connection once the server is available.
- Enable completion notifications and open one to return to the originating thread.
- Correct missing issue details and choose Continue to return to review.
- With submission enabled, send a test issue and refresh its status if the outcome is uncertain.

</details>

<details>
<summary>Phone and tablet</summary>

- Tap the current terminal, expand a group and choose a different member.
- Long-press a thread in Sessions and pin it for quick access.
- In phone v2, search Sessions and apply a group action to the visible matches.
- Select a subagent in Sessions and scroll through its output in Chat.
- Open More, enter Session actions and return to the previous sheet.
- Open Git Details, refresh the data and minimize the overlay.
- Tap Edit, drag a Control Deck section and tap Done to save its order.
- Expand the todo summary and scroll through the checklist.
- Use Add Context to paste text and remove the resulting attachment before sending.
- Send a message, inspect a failed send and choose Retry to resubmit it.
- On tablet, open Project, choose a file and close the full-screen viewer.
- Open More on tablet, rotate the device and return to Chat with the draft intact.

</details>

## Workflows tested

| Workflow | Evaluation |
| --- | --- |
| Drafts · Resume after switching threads or reloading and send once, even after pressing Enter twice | PASS |
| Drafts · Correct a folder search, draft title or prompt before sending | PASS |
| Files · Recover from opening the wrong file and verify only the intended file changed | PASS |
| Files · Interrupt a preview, correct the edit and verify disk contents before and after Save | PASS |
| Files · Open a file in a narrow window and use More without triggering Send | FIXED |
| Files · Find text without the comment bar covering the match | FIXED |
| Files · Press Escape on the first search match and replace it without pressing Enter or saving (automated Chromium) | PASS |
| Files · Narrow and widen the window while preserving the viewer width and accurate resize limits | FIXED |
| Files · Keep selection and scroll position across Settings and thread switches (automated Chromium) | FIXED |
| Files · Select Find, dismiss search with Escape and reopen it with the shortcut | PASS |
| Files · Use the three-dot menu to open a file in the default editor at 320 and 390 px (mocked editor request) | PASS |
| Queues · Expand Prompt lists below pending messages and open the saved list picker | PASS |
| Agents · Open Panel options, toggle Auto-Clear twice and inspect live agents | PASS |
| Workspaces · Open the icon menu, save a named group and verify its membership | PASS |
| Runners · Configure discovery, run a fixture script and stop it | PASS |
| Prompt/context · Expand Calibration and inspect both actions without sending a probe | PASS |
| Updates · Start a simulated update from System and reopen progress from the sidebar | PASS |
| Updates · Keep Settings in place when the update indicator disappears | FIXED |
| More · Scroll the narrow tray, open Options with the keyboard and dismiss it without moving Send | PASS |
| Workspaces · Open Threads and Workspaces on a legacy phone, then press Escape twice to close one layer at a time | FIXED |
| Queues and Agents · Tab from Prompt lists and Panel options into the revealed controls at 390 and 768 px | FIXED |
| Updates · Close the sidebar menu after the last update disappears and return focus to Settings in Compact or Workspaces with the Classic Control Deck collapsed | FIXED |
| Updates · Finish a simulated update and open Details without the result card moving to the top left | FIXED |
| Prompt/context · Expand Calibration, refresh and run a simulated calibration with its running state visible | FIXED |

## Potential workflows

- Restart Web UI with drafts in both split panes and reconnect to each thread.
- Switch workspaces with a split open and reload the saved workspace to check which panes return.
- Switch threads after a storage warning and reopen the draft to compare it with the original.
- Edit an attachment, reload before saving and reselect the original file to check what survived.
- Reorder a queued follow-up with attachments and restore it to the composer.
- Recall a prompt containing a citation and follow the restored chip to its source.
- Search inside collapsed tool output and move to the hidden match.
- Reconnect during feedback delivery and open the queue before deciding whether to retry.
- Pause a spoken reply, resume it and check whether any audio repeats.
- Open a document, change zoom, restart the browser and check the restored page.
- Edit a custom runner, cancel and reopen its configuration to check which fields remain.
- Reconnect during a Guided Git push and refresh the remote status before retrying.
- Reload during a pending issue submission and try to recover its status without resending.
- Rotate a tablet during a file edit and return to the same selection using the keyboard.
