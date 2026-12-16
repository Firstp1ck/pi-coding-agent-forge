# WebUI session sidebar and saved history

Closing a settled Pi tab currently leaves a row with the same title and the same Settled count. The process stopped, but the saved conversation took its place. Users should be able to tell what is still open, close a terminal without losing history, and deliberately delete saved history from Settled.

This plan covers the compact left sidebar in `pi-package-webui`. Keep Classic and top tabs, the OMP picker, temporary sessions, and read-only subagent controls working as they do today. Leave Qt and Remote WebUI alone.

## What the user sees

1. Start with one always-visible list of sessions waiting for input, idle and completed sessions, errors, blank terminals and drafts. Give it no name, heading, count, divider or collapse control. Leave no gap when empty. Keep the existing order and groups. Mark a pending question or approval clearly on its row, including in a collapsed group.
2. **Working** holds running agents, app runners and workflows. Pending input takes priority, even while background work continues. When input clears, recompute from current activity. Finished work returns to the top list.
3. **Settled** holds conversations put away for later, including saved history with no open terminal. Keep Working and Settled collapsible, with their existing counts, saved expansion choices, loading and retry behavior. Show each conversation once. Distinguish an open idle terminal from a closed **Saved** row.

Keep activity, settlement and whether a terminal is open separate. Continue using browser-local settlement for this change, including the current first-load rules after server restart. New work, input, a newer completion or a replaced conversation clears a stale settlement. Keep drafts local. Defer cross-device settlement, automatic aging, pinning, snoozing and archiving. They would change which sessions people see across clients or add unrelated controls.

## Actions

| Action | Expected result |
| --- | --- |
| **Settle** | Move an eligible idle or finished tab into Settled. Keep the process and draft. Block this action during work or pending input. |
| **Unsettle** | Return the row to the top list or Working according to its activity. Reopen a saved session if necessary. Preserve the current selection and draft. Selecting a saved title alone opens it in Settled. |
| **Close terminal** | Stop the terminal and offer Undo for a single idle close. Show "Terminal closed. Conversation saved in Settled." only after the refreshed catalog confirms the row. Otherwise report the close separately from any history error. |
| **Delete session…** | Offer this on closed saved Pi rows in Settled, including older pages. For an open saved tab, explain that the terminal must be closed first. Never implicitly stop work, unsettle or resume a session to delete it. |
| **Discard draft** | Keep draft removal separate. Discard only that browser draft. |

Only when `usesSessionShelves()` is true, replace the regular tab and group × with an accessible **⋯** button. Keep Split, Summary and Settle or Unsettle inline where available. An open tab's menu offers **Close terminal**. A group header offers **Close terminals in this list** for that group's members in this section only. A draft offers **Discard draft**. A Saved row offers **Delete session…** once supported and permitted. Omit empty menus. Never offer bulk deletion.

Keep the menu inside the row or group wrapper so focus stays inside the folder popover. Support keyboard, pointer and touch. Name the trigger for its target. Escape dismisses the menu and returns focus to the trigger. Extend `terminalTabControlKey` to keep focus and menu state across redraws while the target is unchanged. Preserve the existing × in Classic and top tabs.

## Implementation order

### 1. Layout and focus

Update `public/session-shelf-state.mjs`, `public/session-shelves.mjs`, `public/session-shelves.css` and the adapter in `public/app.js`. Keep the internal `inbox` key. Always display its contents while retaining the stored `expanded.inbox` boolean unchanged for older clients. Remove the header, references to its ID and obsolete Inbox wording from tooltips and group actions. When a user moves a row, return focus to that row or its collapsed destination. Background updates must not steal composer focus.

### 2. Row menus and closing

Add the menus to standalone and grouped rows. Use the same activity checks for individual and group close as for placement, retaining existing busy checks. Ask before closing a tab with pending input, an active agent, a runner or a workflow. Name the affected work and recheck targets before acting.

Return each closed tab's ID and verified saved path, if any, from `POST /api/tabs/close` after the process stops. Reconcile this path with a fresh history list even if the first save happened between polls. A reserved filename or missing working folder can leave no visible history entry. After closing an unselected row, focus its visible Saved replacement or a neighbour. Keep a usable empty composer when the last terminal closes. Show errors where the action was taken. A failed history refresh must remain distinguishable from an empty list.

### 3. Deletion without a running terminal

Add `POST /api/tabs/history/delete` for closed persistent Pi history with no required tab. The existing `/resume` delete requires another open tab and its picker stops at 200 entries. Preserve its request format and natural conversation guard. Both routes share ownership checks, file removal and invalidation in `bin/pi-webui.mjs`, `lib/session-actions.mjs` and `lib/server/session-history.mjs`.

Register the new path separately in `lib/server/route-policy.mjs`. Enforce localhost, Host, origin, fetch metadata and JSON checks on the server. Let `GET /api/tabs/history` report `canDelete` for the requesting connection. Hide Delete when the flag is absent or false. On eligible open saved rows, show "Close this terminal before deleting its saved conversation" beside Close terminal. Keep deletion unavailable for OMP and `--no-session`.

Show the title and folder and warn that deletion can be permanent if trash is unavailable. Cancel changes nothing. Require `sessionPath`, `sessionId`, `revision` and `confirmed: true` on the new route. Return an opaque revision per history entry derived from the scanner's `dev`, `ino`, `size`, `mtimeNs` and `ctimeNs`. The displayed activity time can stay unchanged after a write.

Allow linked profile roots. Reject a symlink at the file itself. Verify a regular `.jsonl` file inside the allowed canonical root, the catalog entry and the open file's header ID and working folder. Compare the file handle and a fresh path stat with the confirmed revision immediately before removal. A change returns 409 and requires a refresh and new confirmation.

Coordinate both delete paths, offline rename, close and every launch that names a saved file by canonical path. Include history open, Resume, Undo, startup restore and saved-workspace load. The latter calls `createTab` directly after `workspaceLoadDescriptor`. Reserve the path before checking the file and hold it through launch or mutation and invalidation. Release it on every exit. Concurrent opens can share `openOnce`. Recheck existence inside the reservation before reopening a saved file. A losing rename or reopen must never recreate a deleted file.

Refuse deletion during startup restoration or workspace replacement. Check both current and last known session paths for every live tab, including aliases. Reject open, opening and closing targets. If a tab is still initializing or switching and ownership cannot be established, ask the user to retry. A known blank tab owns no saved conversation. This coordination covers one WebUI server. External writers do not participate in its reservations.

Run the trash helper asynchronously with a bounded timeout and cleanup. Report a move to trash only after confirmed success. If the helper is unavailable, revalidate before the warned permanent fallback and report permanent removal accurately. On timeout, ambiguous failure or disappearance, reconcile and report the outcome without attempting another destructive action.

### 4. Refresh and recovery

On success remove every matching Undo descriptor and evict the path from the catalog and scan cache. Discard scan results from before the mutation and queue the corrected disk cache after any older writes. Invalidate other connected views and refresh on reconnect. Reject stale actions on the server even if another browser still displays the row.

Advance `historyRequest`, remove the deleted row from `savedSessions` and dismiss only its Undo before refreshing. Update counts without changing unrelated drafts, selection or workspace files. Return focus to the next row, previous row or Settled toggle. On failure show the reason, refresh stale state and allow a safe retry. If deletion succeeded but refresh failed, keep the row removed, report both outcomes and retry only the refresh.

## Acceptance checks

- Load a profile with the old top list collapsed. Verify the mixed list is visible without a heading or empty space. Round-trip the v1 settings through the old reader with all three stored booleans intact. Exercise input during work, answer, finish, settle, reopen, unsettle, wake, reload and restart. Check grouped rows, collapsed sections, focus, keyboard navigation, touch and a narrow viewport.
- Open a grouped row menu by keyboard and touch without collapsing its parent. Verify Classic and top tabs retain ×. Check single and group close with only a runner, only a workflow and pending input. Cancel must preserve work.
- Reproduce the original case in a disposable Pi profile. Close the same saved conversation from the top list and Settled. Each time one live tab disappears, the file stays byte-for-byte intact, and exactly one Saved row remains. Check Undo, last-tab close, an unsaved terminal and a missing working folder.
- Close a newly saved tab before the next poll and confirm an active close in a fixture. Verify accurate messages for both, OMP and `--no-session`. Check the close-first explanation and server rejection for an open file.
- With zero live tabs, delete a saved conversation beyond the first 200 entries without starting Pi. Check cancellation, confirmation, persisted removal after reload, stale Undo and failed deletion. Verify unrelated files and drafts survive. Use only disposable fixtures.
- Use controlled pauses to race deletion against history open, Resume and Undo in two clients. Reject uncertain ownership during startup, workspace replacement, tab transitions and close. Finish an old scan and an old browser request after deletion. Check memory, restarted disk cache, counts and Undo for both delete routes. Force refresh failure and verify Retry only reads history.
- Race delete against offline rename and workspace load. Only one operation may use the original file. After deletion, normal workspace load reports `missing_session_file` and starts fresh. Preserve the separate No Project missing-file error. Neither path may recreate the deleted file. Append bytes without changing the title or activity time and expect 409 with the file intact.
- Cover linked roots, a symlink file, missing files, unavailable or hung trash, responsive health checks and accurate recovery messages. Test remote denial, hidden controls, request admission, unsupported modes and the existing `/resume` request format.

Extend the shelf state, adapter, browser, session history, route policy, request trust and session action tests. Run affected suites and the package checks. Update the package README, technical reference and development guide with the visible actions, persistence limits, deletion warning and contributor checks. Replace references to the former Inbox section and draft close action. Keep the separate Attention inbox. Verify links and Markdown whitespace.

Ship the layout and close feedback independently if necessary. Enable deletion only after the server checks and race tests pass. Rolling back the UI must preserve existing local choices and session files. A permanently deleted file cannot be recovered by rolling back the application.
