# WebUI sidebar sync, restart persistence and fast thread loading

When you pin an Unsettled thread on desktop, it should appear pinned on your phone through `/remote`. Settle it on the phone and the desktop should show it once in **Settled** with the pin cleared. Both devices should remember the result after the server restarts. Moving a saved row should never start Pi.

## Baseline and decisions

At `2dba8ca0`, PR 76 preserves saved top placements on restart in the same browser, renders those rows, indexes references, invalidates history before close notifications and reports `hasMessages`. The disk cache already passes the unchanged-file restart test. The old 3,032 ms cold and 23–25 ms warm measurements for 2,094 files describe an earlier build. Remeasure before attributing current delays to parsing.

The remaining costs include starting Pi on Unsettle, serial history requests, unrestricted inactive command requests and reconnects that reuse the first tab list. Organization still lives in each browser. This plan covers items 4 and 6 of [the session sidebar checklist](webui-session-sidebar.md) in `pi-package-webui`.

The user chose to preserve each verified legacy field, accept the first choice for a missing field, show current state and offer retry on a conflict, and open a separate thread for both ways of starting a new conversation. Desktop and authorized remote clients on the same WebUI server share the active workspace's conversation pins, pin order and placement. Each browser keeps its own drafts, draft titles and pins, selection, scroll, composer text and section expansion per workspace. An incoming sidebar edit must never focus a row, switch threads or start Pi.

## Fix identity and recovery before extending the sidebar

The architecture review at `5218853a` found three ways to lose or misplace work. Resume could attach the wrong draft, repeated switches could exhaust browser storage, and a failed switch could block every later Save and Load. Finish the independent changes already in progress, then reproduce these cases on the integrated branch. Pause new callers until the following checks pass and the fixes have independent review.

1. **Verify Resume once.** Both the sidebar and the Resume picker use one operation that holds the canonical path reservation. It verifies the file and conversation ID, checks the identity of any live or pending owner, and decides whether to reuse or launch. It records the verified choice once and returns the tab and any eligible snapshot. A request body, a matching path or a pending launch alone cannot establish identity. Keep the snapshot tied to the verified launch even when priming finishes quickly. Replace open A's file with B at the same path and request B. Reject the mismatch without changing either conversation's choices, exposing its text or rebinding its composer. Also test simultaneous matching and conflicting opens, file replacement during preparation, and fast and slow priming through both entry points.

2. **Keep one copy of each unchanged draft version.** The browser draft store owns retention. Link each working copy, saved revision and recoverable activation to the correct version. Preserve distinct edits, including late writes from a second pane. Sending or discarding a version must still retire its copies. Alternate named A and B beyond 48 departures from A with one unchanged composer. Check that repeated copies no longer consume the recovery allowance, then edit the text and reload from fresh storage. Verify the new text survives, the named snapshot stays intact and a late edit still belongs to the right activation. Keep the existing limits and the visible recovery path for genuinely full storage.

3. **Recover a failed switch before accepting another one.** One coordinator owns staging, commit, recovery and the status reported to clients. On an uncertain write, reconcile the durable switch ID and active revision before deciding which workspace to show. Use the same recovery rules after restart. Preserve the outgoing changes and any selected automatic draft. Never repeat a confirmed stop or launch. If storage is still unavailable, show a recoverable error and prevent destructive retries. Inject a failed rename just before commit with zero tabs and dirty local drafts, then with stopped members. Test a lost success response too. Save and Load must work after recovery, both with and without restarting.

4. **Accept browser context before changing the UI.** Use one decision for boot, catalog, workspace and activation across tab snapshots, stream events, health checks and mutation responses. Apply it before changing selection, retiring tabs, capturing drafts or cancelling queued work. Retain per-record revision checks. Deliver an old health response after a newer boot's tab list, then retry. Deliver late events and replies from the first A after switching A → B → A. The current workspace must remain editable and keep its drafts and selection.

Keep the server sidebar store, history cache, revision events and private browser drafts. Preserve compatibility. Defer broader file moves and replacement of source-sliced tests until these behaviors are stable. Resume the remaining checklist with Neon implementing and Sol reviewing. Leave the pull request unmerged.

## Workspace boundaries

Each workspace owns its sidebar. Saving or switching captures all Unsettled threads, including saved threads without a running terminal, all pins in order, and the browser's drafts. Include Working and pending input in the outgoing active set. Membership follows the workspace even when two workspaces use the same project folder.

**Leave Settled history alone.** It remains shared across workspaces. Never enumerate or copy the Settled list into a workspace, relaunch a thread just because it was Settled, or change settlement as a side effect of switching. A pin on a Settled conversation belongs to the workspace that pinned it. Unpin reveals the underlying Settled row. Show each conversation once in the active sidebar and keep the existing history picker available.

Switching from A to B removes A's Unsettled rows, pins and drafts from the active lists. They must not leak into B or become Settled because a tab stopped. Returning to A restores its choices and local drafts. A saved Unsettled row remains saved until explicitly opened. A conversation deliberately opened in both workspaces has independent choices in each. Confirmed deletion of the underlying file retires that exact identity in all workspaces.

Derive sidebar eligibility on the server separately from history availability. Before applying the unknown-row default in the browser, exclude a conversation held as Unsettled only by inactive workspaces from every sidebar section, count and group action. Keep it available through the full history picker. An explicit choice in the active workspace takes precedence. A pin over an underlying Settled placement in A does not remove that shared Settled row from B. Test these three cases together with a genuinely unassigned saved session on both clients.

## State transitions

| Action | Shared result | Process |
| --- | --- | --- |
| Pin or Unpin | Newest pin first. Unpin reveals the underlying placement. | Unchanged |
| Unsettle a saved thread | Move to top immediately, retaining any pin | None |
| Settle an idle thread | Move to Settled and clear its pin atomically | Unchanged |
| Resume a saved thread | Preserve its latest placement and pin, default unknown saved threads to Settled | Start or reuse one |
| Work, pending input or a newer completion | Wake stale settlement, preserve pin and activity priority | Retain |
| `/new` or New session | Keep source open and unchanged. New thread starts unpinned at the top. | New tab |
| `/resume` or fork | Keep source open. Resume honors target choices. A new fork starts at the top. | Both live |
| Successful in-place identity change such as `/clone` | Preserve the prior saved thread's choices. A fresh identity inherits none. | Retain |
| Close, Classic ×, group close, direct tab delete or successful stop before failed file deletion | Settle surviving history and clear its pin for each confirmed stop | Stop only affected terminals |
| Undo | Restore prior placement and pin if identity, activation and revision still match | Reopen once on success, otherwise reject before launch |
| Workspace replacement | Preserve the outgoing sidebar, inform the user of an automatic save and restore the selected sidebar | Reopen only restorable open members |
| `SIGINT`, crash, shutdown or failed restore | Preserve durable placement and pin for saved rows | No automatic launch |
| `SIGTERM` or `/api/restart` with retained tabs | Rebind verified identities to this boot and keep choices | Reattach via supervisor |
| Confirmed deletion | Retire only the deleted identity and its Undo | No restart |

## Implementation and acceptance checklist

Finish the identity and recovery checks above first. Then complete the remaining thread creation, mobile and synchronization work against the same workspace boundaries, followed by integrated verification and delivery (§11–12). Each change includes regression tests.

### 1. Validate the history cache

Keep `HISTORY_CACHE_VERSION = 1`, the catalog wire shape and `onFileScan` in `lib/server/session-history.mjs`. Check the root and flat mode. Reject malformed rows individually, including invalid integer encodings in the five-field stat tuple, without losing adjacent good entries. Accept a clean negative result (`null`), an absolute nonempty `missingFolderCwd` sentinel, or metadata matching the file path with nonempty ID, absolute cwd, string title, boolean `hasMessages`, finite numeric `sortTime` and parseable `modified` when present. Rebuild incompatible entries once.

Exercise corrupt JSON, malformed valid JSON, absent `hasMessages`, an empty conversation and a mixed cache. In `tests/session-history.test.mjs` require zero unchanged-file reads in a fresh instance after the stat safety window, one rescan after one edit and correct targeted invalidation.

### 2. Distinguish incomplete scans from deletion

In `lib/server/session-history-scanner.mjs` preserve the array API and report incompleteness and hidden paths internally. Keep `list()` compatible. Add `listCatalog()` returning `{ sessions, complete, hiddenPaths }`. Expose `complete` on history reads. Keep hidden paths on the server.

- A clean empty directory is complete. A missing or inaccessible root, failed enumeration, unexpected realpath/stat/open error, short or interrupted read or mid-read inode swap is incomplete. Preserve good cache entries on failure. Never cache interrupted reads as negative. Keep containment and symlink checks.
- A non-session file with a malformed or absent header can be skipped on an otherwise complete scan. Missing working directories, including cached sentinels and final folder checks, hide sessions while retaining their choices.
- No catalog omission proves deletion. Keep saved choices through partial scans, unavailable roots, invalid headers and hidden folders. Retire an identity on verified deletion. Any background cleanup needs a current complete snapshot, exclusion of live and hidden paths and independent confirmation of deletion or replacement. Browser pruning remains limited to proven local removals.
- Test the above failures, truncate → scan → restart → restore, delayed reads and missing → restored project folder. The original ID must recover both pin and placement. A replacement ID must never inherit them.
- Compare canonical cache roots. Distinguish intentional skips outside the catalog from I/O failures. Recheck the handle and path after reading, including the stat tuple. On incomplete discovery never clear or prune unseen cache entries. Verify a failed scan followed by recovery still warm-hits unchanged files.

### 3. Bound startup work

Coalesce concurrent reads for one `mutationGeneration` in `createSessionHistory`. Chain a fresh scan after invalidation. Retain `MAX_SCAN_ATTEMPTS`, ordered `diskSaveChain` and close invalidation before `bumpHistoryVersion` even for an empty path list. Use a deterministic scan barrier to exercise invalidation, ordered saves and simultaneous requests.

Start a best-effort warmup alongside `prewarmCriticalStaticAssets`. Share an in-flight scan or consume its complete result once within five seconds at the same generation. Clear it on consumption, failure or invalidation. Do not let a late result replace a newer catalog. Parallelize npm and Bun root probes in `optionalPackageNodeModulesRoots`. Call `bun pm bin -g` directly, tolerating absent tools and unsuccessful exits. Preserve platform handling, `startupProbeReady`, optional feature audit, initial tab exclusion and health/readiness contracts. Measure cold startup contention and bound warmup concurrency if needed.

Test a slow boot exceeding five seconds. Expire stale results and reuse the validated scan cache on the next listing. Keep Bun's default global root when the executable exists but fails to report its bin directory. An absent executable contributes no roots.

### 4. Store and serve shared choices

Create a separate versioned JSON store in the profile's private `webui` directory after `initializeWebuiShellRollout` checks prior use. Scope its opaque catalog ID to canonical `sessionPathKey` root, flat/custom mode and agent within the profile. Within that catalog key sidebar choices by stable workspace identity, including the initial unnamed workspace. Persist the active identity across restart. Use a fresh activation generation on each switch, including A → B → A. Bind snapshots, edits, revision checks, events, queued work, Undo and migration to the correct workspace. Reject stale requests without applying them to the newly active workspace. Test aliases, distinct profiles, roots and modes. Keep the disposable history cache and the 32 KiB layout request independent.

Serialize mutations in process and under a lock. Use the settings store's atomic replacement, private permissions, bounded lock recovery and Windows retry pattern. Validate before writing. Start with 100 actions and 256 KiB per batch, 20,000 records and 8 MiB per file. Report limits without evicting choices. Keep explicit clears. Preserve unreadable, malformed or future-version files. On a cold failure expose read-only status with a safe error code. Retain any last good view, allow ordinary tab use, refuse mutation and skip import and pruning. Verify lock contention, atomic failure, recovery and cleanup.

Retry lock creation within the deadline if a concurrent release removes its directory before exclusive open. Flush the temporary file before replacement. Distinguish cleanup errors after a commit from failed writes. Test Windows busy-directory cleanup. In degraded mode permit ordinary tab operations under existing permissions, including create, prompt and close, with explicit notice of unsaved metadata. Refuse organization edits, imports and workspace replacement before stopping any tabs.

- Advertise support, boot, catalog and organization revision in `GET /api/tabs`. In `bin/pi-webui.mjs` and `lib/server/route-policy.mjs` add tabless `GET` and `PUT /api/session-organization` under existing authorized interface-preference access and startup admission. Use `Cache-Control: private, no-store`. Retain local-only rename, suggestion and deletion. Test route classification, authentication, origin, fetch metadata, media type, request limits and unsupported OMP and `--no-session` modes.
- Return compact visible choices, monotonic revision, boot and catalog. An unchanged revision check returns no rows. Exclude hidden paths, drafts, titles, transcripts and browser snapshots. Send a revision event only after commit via `broadcastServerEvent`. Keep it independent of `historyVersion`. No history scan, message fetch or catalog reload on an organization edit.
- Require explicit targets, expected per-thread revisions, catalog and boot. Allocate pin order on the server. Commit independent valid targets, report per-target failures and return current state for conflicts (409 for a stale single write). A batch never implicitly acts on unseen threads. Validate at commit. Reject unknown actions and stale identities. A changed boot requires a fresh read.
- On a cold or invalidated catalog use bounded validation of only the requested target. Check catalog membership, containment, regular file, non-symlink, current path/handle identity and a bounded header before accepting a saved target. A cached hit alone cannot authorize a replaced file. Reuse path reservations, fail uniformly for unavailable targets and defer hidden imports. Never accept arbitrary paths or publish hidden records. Test fast actions after close or rename.
- Apply the scanner's exact discovery rules to cold targets, including JSONL suffix, flat versus project directory depth and available working folder. Test nested out-of-catalog files. Reject duplicate targets before applying a batch. Return 200 with item outcomes on partial success and 409 when all edits conflict. Check a lost Pin acknowledgment followed by Unpin against the final intended state.

### 5. Bind each choice to one conversation

Use canonical path **and** verified session ID for saved identity. For an unsaved live conversation use a server-issued identity bound to boot, tab creation and conversation generation. A reserved path alone proves nothing. Invalidate stale requests across replacement, cancellation, restart, workspace changes and tab ID reuse. On first verified save, move the same conversation's state and revision atomically. Reconcile delayed requests against the verified identity or require refresh. A retry can never retarget a successor.

Promote on state and completion updates and before shutdown, including saves between polls. Rebind surviving supervisor tabs only with verified continuity. Drop unmatched transient records once restoration is authoritative. Test colliding IDs, same path with different IDs, Windows aliases, first-save races, delayed writes across `/clone`, pinned blank terminals, promoted drafts and immediate `SIGINT` with no client. Never send a draft reference or draft text to organization sync.

Carry a stable conversation token through `supervisedTabMetadata` and hydration. Rebind verified retained blank tabs to the new boot. Keep undecided pre-upgrade tabs eligible for migration while displaying them at the top. Persist top for genuinely new tabs. On successful in-place replacement (clone or a compatible explicit parent session request), preserve the predecessor, advance generation and detach obsolete state even if the follow-up state read fails. Reject ambiguous edits until resolved. Cancellation leaves identity intact. Invalidate history before notification on replacement and direct tab deletion.

### 6. Own lifecycle changes on the server

Use one transition path with explicit reasons, including direct `DELETE /api/tabs/:id`, `POST /api/tabs/close`, partial group closes, workspace load, Classic, both `/api/tabs/history/delete` and `/api/session-delete`, clone, Resume, retained restoration and shutdown. Never infer Close from a browser snapshot. Record new live top placement without overriding existing choices or preempting migration of pre-upgrade tabs with defaults. Preserve choices on Resume regardless of concurrent edits.

Serialize work, input, completion and explicit settlement together. Compare activity inside the transaction, using boot-scoped completion serials and durable timestamps across restarts. Check work and pending input before Settle. A delayed wake must not undo a newer settlement. Skip unchanged writes. Test with no browser, concurrent completion and Settle, runner and input transitions, failed stops and both partial close and delete results.

Bind Undo to the verified closed identity, pre-close snapshot and post-close revision. Validate again before reopening and applying the snapshot. Reject a replacement file or superseded choice. Rebase completion marks and replace all identity fields for the reopened tab, including unsaved cases. Apply before refresh. Retain `tests/session-close-undo.test.mjs`, including pin-only legacy settlement. If metadata fails after a stop or deletion, expose partial success and retry only metadata. Keep `SIGINT` child shutdown semantics. Stop accepting writes and drain pending writes and first-save promotion within a bounded shutdown deadline before exit. Check for lost acknowledgments, stale locks and temporary files.

Await the saved-at-close check before publishing Undo. Return 409 without reopening on a superseded choice, workspace switch or mismatched identity. After confirmed deletion retry retirement from server-owned evidence keyed by exact identity, independent of public edit validation. Test retry with the file absent and with a different file now at that path.

During shutdown capture identity while RPC is available and drain accepted edits. After child stop, verify any final file flushed on exit against that captured identity, then flush promotion and cache writes. Budget the hard exit deadline for the bounded phases, including lock and replacement retries. Test a delayed first save at stop and retained blank-tab restart.

### 7. Start a new thread and switch workspaces safely

For normal Pi `/new` and New session (`POST /api/new-session`), share creation logic in `bin/pi-webui.mjs`. Use the source project's actual cwd, including worktrees. Retain `createNoProjectResetTab` semantics for private folders. Apply normal new-tab defaults. Keep OMP and explicit `parentSession` compatibility, existing admission, read-only, idle, queue and transition safeguards. Leave source identity, terminal, settings, transcript, unsent text, placement, pin and stream intact. No reset or cancellation of source state. Serialize competing transitions and clean up failed launches.

Return `data.nextTabId`, new tab, tabs and `sourceTab`. Use `followFreshConversationResponse` in `public/app.js`. Only the initiating browser should switch and only while its source context is still current. Test both paths, source selection change before acknowledgment, stream routing, remote focus, duplicate clicks, failure and first save. Update the HTTP and No Project harnesses, ownership, resource-lifetime, mobile and parity checks for the changed contract while preserving unrelated coverage.

Update the confirmation text to describe the separate thread. Preserve project worktree metadata and leave the source's message cache intact.

#### 7a. Save the outgoing sidebar before loading the next one

Keep **one automatic workspace draft** outside the 20 named workspaces. When leaving a workspace the user has not explicitly saved, save it to that slot, tell the user where to find it in Load workspace, then load the selected target. A newer automatic save replaces only the previous automatic draft. Explicitly saving a workspace retains it by name without using that slot. Do not duplicate an explicitly saved, unchanged workspace. Preserve unsaved changes without silently overwriting a named save. Never delete conversation files or unsent text when replacing the slot. Keep saved conversations that lose their last workspace reference discoverable through history.

A named save captures a revision of the workspace layout and choices. Editing its working copy leaves that revision intact. Explicit overwrite creates a new revision under the same name. Track the working copy separately from the named revision and the automatic slot. If A changed after Save, switching to B puts the changed copy in the automatic slot. Loading named A restores its saved membership and pins. Loading the automatic draft restores the changes. Test both after restart. These snapshots reference the same underlying conversations and never roll back messages or undo deletion.

Keep the active pointer, working state, automatic draft and pending switch in the profile and catalog store from §4. Keep the existing workspace file and its override compatible with v1 named descriptors. Bind new named sidebar data to the exact saved revision in the scoped store. A foreign, missing or changed legacy snapshot cannot inherit private choices. Protect named writes with a lock, durable replacement and strict validation. Never write back the empty fallback from a failed read. Keep unsupported versions intact. Deleting a named save removes its reference, leaving the active working copy, other revisions still in use and conversation files intact.

Stage the validated destination and outgoing recovery data durably before stopping tabs. For a switch, commit the new active pointer and automatic slot together in one atomic replacement. For named saves spanning files, stage the scoped revision first, verify the descriptor write and finalize only that revision. Resolve interrupted writes on restart against the recorded revision. Inject failures before and after each commit, including a swap with the automatic slot. Do not rely on the tab list alone for crash recovery.

Capture workspace membership, placement, pin order, restorable open members, groups and active member. Distinguish open from saved-only rows. An unpinned Settled terminal is outside the snapshot, even if open. A workspace with zero terminals but saved Unsettled rows, pins or local drafts is saveable and restorable. Adjust the current open-tab-only save checks. Do not silently truncate to the existing 30-descriptor limit. Support the full sidebar independently of process restoration limits. Surface any inability to preserve open members before switching.

Keep the full named snapshot in the scoped store when v1 cannot represent it, including zero-tab and over-limit cases. Include it in the same picker and named limit without fake tabs or a truncated v1 copy. Explain which new saves older clients cannot see. Never migrate a foreign catalog's private choices by matching a workspace name.

Validate and capture the selected destination before replacing the automatic slot, especially when loading the previous draft itself. Preserve the outgoing identity through save and activation, including explicit naming, so drafts stay attached. Keep the selected draft recoverable on failure. Coordinate activation and metadata durably so a crash cannot pair one workspace's tabs with another's sidebar. Preserve existing warnings and cancellation for stopping work. No name prompt is needed for automatic saving.

Store the verified session ID with each restorable file path. Inside the path reservation verify catalog membership, regular file and current header identity before launch, reuse or composer rebinding. On mismatch skip the member, warn and retain the original local text for recovery. A replacement at the same path must receive neither the launch nor the previous pin or text. Legacy path-only workspace entries cannot prove continuity. Preserve legacy restore support with the existing path safeguards and never infer ownership of private text or organization data from path alone.

#### 7b. Keep unsent drafts with their workspace

Scope standalone drafts in `public/draft-conversations.mjs` and desktop and mobile composer drafts in `public/app.js` by catalog, stable workspace and draft or conversation identity. Preserve unsent text, draft folder or No Project choice, title and draft pin before tab retirement. Map restored tabs to their new IDs, including unsaved tabs. Avoid resurrecting discarded or sent drafts. Never include private draft contents, attachments or local draft references in shared organization data. Keep local recovery possible when another device switches workspaces, a split pane saves late or a browser reconnects. If local persistence fails, warn and retain an accessible copy instead of clearing the composer.

Bind browser draft recovery to the corresponding saved revision or working copy, never a reusable slot name or tab ID. Preserve edits after Save with the working copy. A load must not overwrite newer unsent text with an earlier snapshot. Track completed sends and discards across copies of the same draft. Verify the named A and automatic draft case with different draft text on each browser.

Allow the initiating browser to signal local draft presence with a boolean when saving or switching an otherwise empty workspace. A browser without those drafts cannot clear them or infer their absence elsewhere. Keep local recovery by outgoing identity even when another client switches away or replaces the slot. Capture text for excluded Settled terminals too, without adding them to the workspace or relaunching them. Warn about active work and unsaved terminals before stopping them.

#### 7c. Make the transition visible as one switch

Propagate a workspace-switch reason through closure and events. Skip Close settlement and Undo recording, invalidate prior Undo on activation change and preserve outgoing browser drafts before any tab cleanup. While replacing tabs, reject competing creation, Resume, Undo, organization edits and both New session paths with 409. Refuse partial catalog reads with a retryable 503 or explicit incomplete snapshot. Guard operations that began earlier by rechecking the activation before commit.

Include workspace identity and activation generation on tab snapshots and switch notifications. Handle the closing reason and `webui_workspace_loaded` in the client. Reconcile through the authoritative snapshot if events are missed. Test a second device with unsent text during a switch to zero tabs, no duplicate blank draft, no partial list, stale Undo refusal and competing tab creation.

Reuse the validated workspace replacement flow in `loadWebuiWorkspace` and `lib/webui-workspaces.mjs`. Bind the save to the confirmed tabs, identities and activity. Revalidate before stopping. If identity changes, a descriptor would be lost, the draft cannot be saved, or the storage limit is reached, leave current tabs open and explain how to recover. Keep the draft if stopping or loading fails, name it in the partial result and reconcile only confirmed stops. Avoid duplicate operations on retry. Do not change workspace permissions or silently overwrite named workspaces.

Exercise the picker and dashboard, cancel, save failure, active work, partial load, repeated switches, full storage, concurrent tab changes, No Project, identity isolation, interrupted requests and restoration after restart. Extend `webui-workspaces-harness.test.mjs`, `webui-workspaces.test.mjs` and the workspace browser checks. Test a full named list, more than 30 members, a draft-only workspace, loading the automatic slot while replacing it and an explicitly named save.

### 8. Upgrade without erasing choices

Read `pi-webui-session-organization-v1` and the legacy shelf record before first-visit reconciliation. Import unscoped legacy choices and local drafts into the initial workspace once per catalog. Do not seed every subsequently opened workspace from the same records. Keep legacy named workspace files loadable. Do not settle a durable top entry just because it still has an old tab ID. Verify both saved identity fields, or a uniquely provable current live binding. Skip ambiguous, identity-less, recycled or stale tab-only records. Defer potentially recoverable matches until verifiable. Never guess across catalogs. Preserve the original readable records and existing Inbox compatibility, including the ignored old collapse state.

- Offer only recorded values. An absent v1 pin is unknown. Under lock the first accepted value for each missing field wins. Persist explicit negative decisions such as `pinOrder: null` for Unpin, Settle and Close. A default inferred for display cannot suppress an existing browser choice. Old active settlement marks must still respect newer work.
- Submit only matches verified against visible saved or live rows. Reconsider unavailable records on catalog change without a retry loop. Sort verified legacy pins oldest first across bounded batches, ensuring newest-first display. Wait for acknowledgment before sending the next pin batch. Retry safely after interruption or lost acknowledgment. Keep progress per browser and catalog separate from both v1 records. Advance only for acknowledged items, including fields already decided. Do not upload defaults on read failure. Never mark skipped recoverable records complete.
- With sync enabled keep browser draft data local, leaving pre-upgrade live and saved records intact for rollback. Do not mirror server decisions to a global key. Older servers without the capability retain local behavior, including `beforeRefresh` and `sessionOrganization.reopen` with rebased marks and partial-close handling. Keep old clients' `includeSnapshot: false` support. An advertised server failure must not silently switch to local authority. Denied storage must still allow shared reads and edits.
- Test both import orders, multiple batches, a pin-only record with underlying legacy settlement, pending hidden rows, immediate upgrade after `SIGINT`, older client rewrites, interrupted imports, explicit clears, rollback, unavailable and newer storage, and switching session roots.

### 9. Project shared choices and perform local actions

Read organization alongside initial catalogs as soon as identity is known. Project shared state plus pending local actions with no writes from rendering. Reuse `createRefIndex`, saved top rendering, inline Settle, `saved-settle:` control keys and existing layout/focus behavior. Index saved rows by normalized path with ID checks and index live owners. Match by path and ID when known. Allow pathless ID fallback only when unambiguous, including `liveOwnersOfSession`. Keep ambiguous destructive actions unavailable. Never hide two distinct files with one ID. Test linear lookup equivalence, earliest match, learned identities, Windows normalization and bounded match counts.

- Share action handling for inline buttons, menus, group actions, Unpin all and conversion of a pinned draft to a real conversation. Send only the resulting conversation choice. Render immediately and queue requests in order per thread. Chain revisions from acknowledgments. On conflict cancel dependent queued writes for that thread, apply the latest server state and offer explicit retry of the intended change. Keep unrelated successes. On an uncertain outcome read first, recognize convergence without pin reordering, and never blindly replay. Test rapid Pin → Unpin and partial group conflicts.
- Remove Unsettle from `resumeSavedSession`. Move and focus the saved row on the initiating device without a history POST, Pi launch or selection change. Settle clears a pin and focuses the destination. Keep saved top rows outside the Settled limit and count. Retain the saved top menu (Open, Pin, Settle, separator, Delete where authorized), Rename and no terminal Close.
- Clicking a title requests `includeSnapshot: true` and uses `deferPrime: true`. Paint the provisional transcript before priming finishes and retain digest verification. Disable local duplicate actions during open. Respect newer shared choices during Resume. Test snapshot-first opening, current selection guards, one Pi start, saved top and settled opens, no old settlement replay and no focus theft.

### 10. Reconcile across reconnects and bound inactive commands

Include current organization and history revisions, boot and catalog in the stream greeting or perform equivalent unconditional catch-up on open. Cover the first three seconds when ordinary foreground refresh is suppressed. Piggyback on `GET /api/tabs` checks from the attention scheduler and `createHistoryVersionWatcher` for a selected draft with zero, one or multiple tabs. Cover a selected idle tab with a failed stream. One abortable fallback request at a time, capped backoff, no duplicate polls. Stop the fallback on hide, teardown or stream recovery. Coalesce startup, event, foreground and reconnect reads. Ignore stale request, revision, boot and catalog responses. Refresh the relevant catalog for real membership changes only.

Preserve zero-argument `initializeTabs()`. Consume the startup promise once. Keep initial `?tab=` and `reloadView` selection pending through initial failure until the first successful load. Fetch fresh tabs with `selectStored: false` on subsequent Retry connection, preserving restart and observed external boot change. Coordinate `noteServerBootIdentity`, `pageshow` and foreground reconciliation through the active startup request. Never cancel initial selection, replay it, or lose a newer boot while waiting.

Use the health response's boot identity on Retry. Track the highest observed revision per activation and chain a follow-up read when an event overtakes an in-flight response. Bound failures with backoff. Test this race, Classic and top tabs without a stream, and foreground recovery after failed initial selection.

Keep `prefetchInactiveTabCommandCatalogs`. Defer until critical startup refresh completes, then drain immediately even with only two tabs. Skip non-running, removed, active or already fetched tabs and cap inactive command requests at two. Preserve Summary. Cover `tests/mobile-static.test.mjs`, `tests/workspace-save-load-static.test.mjs`, `tests/session-history-version.test.mjs`, `tests/tab-metadata-ordering.test.mjs`, scheduler and browser Summary tests.

### 11. Verify behavior and measure performance

Use a disposable real server with separate desktop and authorized phone `/remote` contexts, storage and origins. Extend `tests/browser/persistent-threads.spec.mjs`, `session-history-actions.spec.mjs` and targeted harnesses.

- With zero terminals Unsettle and pin a saved thread, then pin another. Check order, Unpin on the phone to reveal top, repin and Settle remotely. Check both counts, uniqueness, independent selection, expansion, scroll, drafts and focus. Repeat with live tabs, unseen events, offline edits and foreground recovery, Classic and top tabs. Inspect traffic for draft data and unintended writes.
- Switch A → B → A across desktop and phone with the same project directory. Include open and closed Unsettled rows, ordered pins, a pin over Settled, unrelated Settled history, a pinned local draft and unsent composer text. Verify independent sidebars, untouched shared history, no extra Pi launches for saved rows and private draft restoration per browser. Deliver a delayed edit and stale event from the first A while B is active and after returning to A. Repeat after restart and with the automatic draft slot.
- Exercise all transitions above. Check both restart modes with page reload and page left open, zero or one idle tab, Retry and boot detection. A fresh browser with empty storage must recover pins and placements after the original browser clears storage. No duplicate blank draft, stale boot error or unexpected Pi process. Test partial failures and lost acknowledgments.
- Split the restart case in `tests/browser/session-history-actions.spec.mjs`. Send a real non-preserving shutdown with a live pinned or Unsettled thread, without first calling `closeAllTabs()`. Separately exercise explicit server close followed by restart and require Settled with no pin. Keep the metadata-only Unsettle case at zero launches.
- Compare the merged baseline and candidate on the same 2,000-file fixture and a read-only profile catalog with isolated cache, aggregate results only. Measure cold and warm scans, fresh-process cache hits (target median below 30 ms and zero rescans), and cold and warm boot to readiness. Keep environment and data constant, run at least three repetitions and report medians and ranges.
- Measure desktop and mobile remote time to usable saved rows from initial navigation and reconnect, and click to snapshot paint with delayed priming. For each median target at most baseline plus the larger of 10% or 100 ms. Include readiness and inactive tabs. With writes held for two seconds, move ten rows locally within 100 ms each, with bounded requests, zero Pi starts, history opens or extra scans. On a healthy fixture converge within two seconds of commit with a stream or within one 15-second watcher interval plus two seconds without. Check the concurrency cap and absence of redundant polls.
- Exercise workspace switching, New session and sidebar workflows in the shared preview, including narrow, crowded, empty, error and recovery states. Keep screenshot evidence and run independent GUI passes in sequence. Reproduce findings before fixes.

### 12. Document and deliver

Update [the related checklist](webui-session-sidebar.md) where verified. Preserve unrelated open items. In `README.md` show desktop Pin, remote Settle, metadata-only Unsettle, new thread and workspace draft recovery. Explain storage scope, upgrade, defaults, older clients, rollback limits, recovery and errors in `TECHNICAL.md`. Record contracts, scanner behavior, startup, lifecycle, migration, route access, benchmark methodology and tests in `DEVELOPMENT.md`.

Run focused Node and Playwright checks during development, package and repository checks before delivery, dependency checks, local links and `git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'`. Independently review persistence, migration, authorization and recovery. Archive the plan only after verification, keep links valid, open and link the PR, review its final diff and leave it unmerged.

### 13. Repair the complete browser suite

The maintainer requires the entire Chromium suite to pass before opening the PR, including failures reproduced on main. Start with the 65 unresolved cases recorded below. Keep unrelated repairs in separate commits. Reproduce each failure, check the intended behavior against the user interface and documented contract, and distinguish product defects from outdated fixtures. Retain meaningful assertions and existing coverage, including keyboard access, narrow layouts, draft ownership and the limits on streaming work.

- Verify update receipts and reconnects, model selection and effort controls, and long or interrupted streams.
- Check composer controls, project files and activity, Settings, responsive layouts, accessibility and offline recovery.
- Run the affected tests after merging each group of fixes. Run the complete package browser suite on the integrated candidate without retries, with the existing opt-in performance case enabled. Verify any newly failing cases and repeat the full browser check until green. Record the results and remaining repository checks before delivery.

### 14. Repair the two repository packaging checks

The maintainer approved both changes in separate commits. Review the Guided Git source changes against the portable adapter before accepting its new fingerprint. Check that no other catalog entry changes. Remove the GUI Testing skill declaration and packing entry until the package includes the skill. Keep the extension entry and the separate portable adapter. Verify both packages, their packed contents and repository readiness.

## Problems

The package check passed 314 of 328 test files on the first complete run. The Git fixture inherited an author override from the test command. Removing that override restored its expected author. Several checks assumed earlier UI or server contracts. The history tests also caught a missed notification when a saved file disappeared and returned. The server now verifies the file and session ID before notifying clients. A delayed missing-file result can no longer trigger a second notification after verification. All 328 files have passing results across the full run and targeted reruns.

The full Chromium run at `a930881a` passed 940 cases and failed 92. Earlier failures prevented 13 more cases from running. The separate performance check passed in its opt-in run. All 16 new workspace, startup, send, phone and cross-client scenarios passed. The phone's active thread details measured 3.89 to 1 contrast on Mocha. With opaque theme colors they measured 8.87 to 1 on Mocha and 4.71 to 1 on Latte.

Focused reruns through `89d86ed6` passed 32 of the original 92 failures. All 13 blocked cases ran independently and eight passed, including Guided Git after the startup fix. The other 60 original cases and five streaming checks also failed on unchanged main at `78156388`. One transcript scrolling check failed intermittently on both branches. Matching failures establish that main can reproduce them. They do not rule out differences in the causes.

Two earlier integrated checks passed 180 of 180 and 74 of 74 Node tests, and 73 of 73 and 49 of 50 Chromium cases. The single failure was a keyboard test at 1100 × 220. Both branches showed 99.41% of the last option when the test required 100%. Independent review cleared the fixes for these separate problems.

- A failed group write in one workspace could erase another workspace's groups on reload. The browser now retries only a matching activation's group changes and preserves unrelated preferences. A layout without group data can still select the active tab.
- New thread now waits for its click handler and the initial tab selection. A browser trace confirmed that the first enabled click opened the dialog. Retry also restored a zero-tab workspace.
- Closing a background tab leaves the current unsaved draft selected. Reopening Summary immediately after Cancel no longer discards the new request.

The repository readiness check passed all 102 packages across the original run and focused reruns. Grill Me needed its locked dependencies and the repository's Pi dependency. The maintainer approved two separate packaging fixes for the other failures on main.

- Only the README changed among Guided Git's nine fingerprint inputs. Two independent checks agreed on the new fingerprint. Commit `e56783e6` updated that entry alone. All four catalog tests passed. The catalog retained 123 skills from 69 packages, including both portable adapters. Bun's publishing dry run passed. The readiness script warned that npm already has this version.
- Commit `710aa7df` removed the unshipped GUI Testing skill from the extension manifest and file list until the skill is ready. Type checking, 105 tests and both publishing dry runs passed. Two archive checks returned the same 76 files, including the extension entry. The first local verification script expected an array from npm. Reading the single entry in the returned object confirmed the contents. The hardcoded-value warning concerns a planning document outside the archive.

Through `1b8e4c4d`, 22 of the 65 Chromium cases that also failed on main passed in integrated reruns. The picker, updates and streaming groups passed 24, nine and eleven browser checks respectively. The picker now fits its action buttons inside the provider columns. A lost update reply stays unverified until the transaction is checked. Transcript search waits for the requested navigation before refreshing its match count, and scrolling no longer writes to an already hidden citation button. Independent review cleared these changes.

Through `f9f3e264`, integrated reruns covered 64 of the 65 cases. The second set of picker checks passed all 32 cases with explicit model scopes. Settings, Intercom and layout checks passed all 71, including full keyboard visibility at 1100 × 220. Project files and drive navigation passed nine cases. Keyboard access, accessibility and shell behavior passed 24. The last case passed at `4f522ff3`. The startup report now identifies the missing Settings module, which fell outside the first 24 imports. The browser runs up to six checks at a time for up to six seconds after startup fails. Successful startup sends no diagnostic requests.

Independent review found two additional Control Deck problems. Two page loads with only panel widths on the server caused the browser to save default placement and collapse choices. Shrinking the right panel changed the left separator's announced width from 1432 to 1496 pixels while the panel stayed at 1432. Pressing the left arrow then enlarged it to 1472 pixels. Both reproduced in separate Chromium checks.

At `78bf96b8`, the same two loads sent zero writes. The separator announced 1432 pixels and the first left arrow reduced the panel to 1408 pixels. All 23 focused Node checks and 31 Chromium cases passed. Independent review cleared both fixes and the startup diagnostics.

The full Chromium run at `78bf96b8` passed 1,030 of 1,057 cases in 18.9 minutes, including the 2,000-session benchmark. It used two workers, zero retries and no skips. All 27 failures passed focused reruns through `6c347770`.

- Thirteen Git setup and eight Settings cases depended on startup writing default preferences. The new checks verify that fresh settings stay unchanged. Cancel also preserves nondefault Git preferences across reload.
- Three cases interacted before their controls were ready. Another measured a compact row across two renders. The tests now wait for startup and measure the controls in one frame.
- A delayed focus change interrupted a keyboard Stop hold and displaced the Files search selection. The browser now respects newer focus and cancels a hold when the thread changes. All 26 mobile, Overview and startup cases passed.

The wider rerun exposed two more intermittent failures in the session shelves. The Classic drawer failed to open after closing all live tabs, and Settle remained available on a background thread awaiting approval. Seven startup tests also failed because their isolated JavaScript environment lacked the new focus helper.

- The Classic drawer test now waits for the controls to initialize. The phone Resume tests hold the live response until the saved transcript appears, then verify the live transcript replaces it in the same thread.
- The activity tests now distinguish an accepted Settle from a rejected one. When a pending approval wins the race, the browser refreshes the row and disables Settle without resubmitting it. All 88 focused Node checks and 20 shelf browser cases passed at `d4e32da1`.
- The startup tests now use the same focus check as the browser. All 81 focused Node tests passed, including Stop holds across thread switches and replacements.

The full Chromium run at `d4e32da1` passed 1,048 of 1,059 cases in 17.2 minutes. Six failed and the streaming failure blocked five later cases. A separate trace reproduced both navigation failures. Redrawing the sidebar replaced the selected button with one for the same action and thread. The focus guard treated it as a new user choice and left focus there after Enter. The remaining failures involved a composer layout reset, a grouped Summary target, a 170-pixel scroll change during compact streaming and a Git stash read during Pop.

- Composer layout cases now use separate servers. Summary cases clear previous groups and use distinct project folders. Git tests wait for the mutation response before inspecting the stash and file. All 25 browser cases across these three files passed.
- Scrolling away from the latest message cancels pending phone keyboard scroll adjustments. In Chromium the two paused readers stayed at 1,188 and 2,532 pixels. The reader following new output moved from 3,279 to 3,873 pixels and stayed attached. All eleven streaming cases passed.
- Enter recognizes the same selected button after a redraw and respects focus on other controls. Review caught a regression when a citation draft hid the plain text input. Separate browser checks reproduced the failure in both layouts and verified that both now focus the visible citation editor. The combined rerun passed 22 Node tests and 17 browser cases.

At `68d677c0`, Chromium passed 1,059 of 1,064 cases in 17.6 minutes. Two failed and three workspace cases could not run. The advanced picker test opened its context menu while the previous model change was still refreshing the footer. All five picker cases passed after waiting for the model change and refresh to finish. In a separate workspace check the custom group appeared with zero pins while the fresh browser's history request was held. Releasing that request restored all three saved pins in order.

The full WebUI package check at `144171ac` verified syntax in 194 files and passed all 330 Node test files. All 82 local documentation links and anchors resolved. The package readiness check passed with Bun's dry run. npm rejected its dry run because version 0.12.2 was already published. No release was attempted.

The four architecture checks above passed focused verification before work resumed on thread creation and phone navigation. A later review found one more way to miss a pending approval. A sidebar read can return the new placement before the activity event arrives. In Chromium the row moved to the top in 63 ms, but Settle remained enabled for the full 2.6-second check after the browser received the event. The browser now tracks activity refreshes separately from placement revisions. On the integrated branch, Settle disabled within 97 ms for the delayed event and 90 ms for the ordinary event. Both opened the correct approval dialog. All 88 focused checks passed.

The independent preview pass verified pinning, Unsettle, draft recovery and the narrow drawer. Resume correctly left a Settled conversation in place. The second independent pass could not start because the provider reached its weekly limit.

Focused checks confirmed these corrections.

- The guides now distinguish ordinary selection from the active thread saved with a workspace, qualify draft privacy and project exceptions, and explain which errors make storage read-only. The older workspace limit counts open tabs. Independent review confirmed all five corrections, and all 81 local links resolved.

- A background approval now disables Settle within 95 ms in the ordinary event order. Shift+F10 keeps the desktop menu open and focused across a sidebar update. Both keyboard reproductions, 114 focused Node checks and 22 Chromium cases passed.
- Seventeen static checks still expected older startup, navigation and rendering code. The updated checks cover each behavior in its current handler. All 37 focused tests passed and independent review confirmed the assertions retain their intent.
- The first browser benchmark hit its deadline while closing the sign-in page during a redirect. Waiting for the redirect before timing navigation resolved the hang. Three runs with 2,000 sessions passed every timing limit. Median time to usable saved rows was 549 ms on desktop and 479 ms on the phone. A notification obscured the phone's Resume picker for about six seconds on the baseline. The new phone sidebar avoids that delay.
- A restart during startup can consume the initial tab choice before the next server responds. Retry and foreground recovery now remain available if that second request fails. The reconnect test waits for a new tab to appear before checking that the original draft and selection survived. All 106 focused Node checks and 20 Chromium scenarios passed, including authenticated phone sync, offline edits and zero live tabs.
- Searching for one member of a phone group now limits Open, Pin, Settle and Close to the visible result. Tapping a subagent shows its output in Chat. All five phone and layout cases passed. A separate check saw exactly one target for one search result.
- The shared preview restored the saved workspace with one thread, then restored both threads and the unsent note from the automatic draft. The 390-pixel drawer showed the pinned row and 37 Settled conversations. Closing both terminals kept the saved pin visible. The first preview controller lost terminal input during the shutdown check. After cleanup, a fresh fixture verified the New session button, a failed Retry and recovery after restart.
- Typing the same prompt again during the first send creates a separate draft version. A fresh page recovers the second copy after the conversation receives its saved identity, including when a workspace switch captures the text before the reply.
- Retrying a failed local write now updates the automatic draft from the original workspace activation. All twelve cases passed for edits, additions, composer text, deletion, discard and clear, both before and after another pane returned to the named workspace.
- Reopening Summary during generation and replacing the conversation clears the earlier progress indicator. The old reply leaves newer results intact. All 39 focused checks and three Chromium cases passed.
- Chromium verified Classic and mobile-v2 phone controls, workspace switching, send recovery and separate threads in eleven combined cases. A corrupt sidebar file produced a read-only warning on both phone and desktop. Resume remained available and the server left the file unchanged.
- When one pane sends and another edits before the reply, a fresh page restores the newer text. Chromium covered ordinary sends, `/new`, the first send from a standalone draft, manual mobile Retry and a follow-up in the sending pane.
- Viewing a saved draft and returning to a live thread leaves the automatic revision intact. All four workspace browser scenarios passed, including the control with edits.
- A malformed working folder in one cached session no longer hides adjacent history. Cold and warm results matched the earlier scanner. Fresh-process warm medians were 19.65 ms for 2,000 synthetic files and 23.55 ms for the read-only profile, with zero file rescans.
- Starting WebUI with a session selector used to reopen the source conversation through New session or `/new`. Both actions now start distinct conversations and preserve the configured model and session directory. An ahead-of-client workspace response triggers a fresh tab read without applying stale tab data.

The implementation workers resumed automatically after the provider quota reset. A detached test supervisor also recreated files after cleanup. The fixture now waits for shutdown before removing its temporary directory. Both normal teardown and an interruption after the first server stopped left the directory empty.

## Out of scope

Cross-server sync, sending local drafts, an extra database, read-only preview on title click, seeding the authoritative messages cache, wire pagination, bypassing canonical path checks, weakening startup readiness, grouping saved rows into live folders and restoring live tab order after non-preserving shutdown remain outside this change. Defer extra history response caches and scan lifetimes until a measured need justifies their invalidation costs.
