# WebUI sidebar sync, restart persistence and fast thread loading

## Problem and intended outcome

When you pin an Unsettled thread on desktop, it should appear pinned on your phone through `/remote`. Settle it on the phone and the desktop should show it in **Settled** with the pin cleared, without a reload. Both devices should remember the result after a server restart.

Three problems in `pi-package-webui` stand in the way.

1. **Unsettled sidebar placement is lost on server restart.** Stopping and starting `pi-webui` from a terminal (`Ctrl+C` -> `SIGINT`) runs `shutdown("SIGINT", { preserveSessions: false })`, which stops the RPC supervisor and all live Pi tabs. On the next boot, surviving conversations return from `/api/tabs/history` as disk-only `saved` rows. Although browser `localStorage` (`pi-webui-session-organization-v1`) already stores `{ sessionId, path, place: "top" }`, `sessionOrganization.reconcile()` unconditionally maps every `kind === "saved"` row to `settled` before checking `entry.place`, and `renderSessionShelves()` never renders `saved` rows in the top list. Additionally, both `waitForServerRestart()` and `retryServerConnection()` call `initializeTabs()`, which awaits the stale module-level `startupCatalog` promise from initial page load instead of fetching fresh tabs from the new server boot.
2. **Thread loading takes multiple seconds on restart and when unsettling threads.**
   - `isValidCachedScanMeta()` in `pi-package-webui/lib/server/session-history.mjs` requires `typeof meta.hasMessages === "boolean"`, a field `session-history-scanner.mjs` never emits (`{ path, id, cwd, title, modified, sortTime }`). On every server restart, 100% of cached valid sessions are rejected and the full session directory is re-scanned from disk (measured on `~/.pi/agent/sessions`: **3,032 ms** cold vs **23–25 ms** with valid cache reuse across 2,094 files / ~2.8 GiB / 1,638 visible sessions + 456 missing-folder sessions).
   - `sessionHistory.list()` is never warmed at startup and serializes concurrent calls rather than sharing an in-flight scan for the same `mutationGeneration`.
   - Clicking **Unsettle** on a saved row eagerly calls `POST /api/tabs/history` (`includeSnapshot: false`), spawning a full Node + Pi RPC child process per unsettled thread even before the user opens or messages it.
   - `prefetchInactiveTabCommandCatalogs()` fires unbounded parallel `GET /api/commands` requests for every inactive live tab on `refreshTabs()`, competing for the browser's 6 HTTP/1.1 connections during startup/reconnect.
3. **Pins and placement differ between devices.** The server shares live tabs and saved history, but `public/session-organization.mjs` keeps pins and placement in browser storage. A saved thread pinned on desktop can be buried in Settled on a phone connected to the same server.

Firstpick requested two-way sync on 2026-12-16. This changes the scope of [the session sidebar plan](webui-session-sidebar.md) and supersedes the browser-only design reviewed by the council. The server storage, upgrade and conflict rules below are proposed for review. The earlier review did not cover them.

## Key architectural decisions

1. **Share pins and Unsettled/Settled placement through the WebUI server.**
   - All authorized browsers on the same WebUI server and session catalog share **Pin**, **Unpin**, **Unsettle** (`top`) and **Settle** (`settled`) for live and saved conversations. This works across addresses and browser profiles, including `/remote`. A new browser reads existing choices on first load.
   - Pins appear newest first on every device. Pinning preserves the underlying placement. Unpin reveals that placement. Explicit Settle clears the pin in the same update. Working and pending input still follow current activity.
   - Unsent drafts, their titles and pins, active selection, scroll position and section expansion stay local. Receiving a change must never select a thread, move composer focus, replace a draft or launch Pi. Preserve the v1 browser formats for migration and rollback.
   - Keep `SIGINT` shutdown semantics (`preserveSessions: false`) so `Ctrl+C` continues stopping child Pi processes cleanly.
2. **Make `Unsettle` on saved rows metadata-only (explicit contract update).**
   - Move the saved row immediately and focus it on the initiating device. Save the change through a small background metadata request. The action makes **zero `POST /api/tabs/history` requests and starts zero Pi processes**.
   - This revises items 4 and 6 of the sidebar plan. Update the guides and `tests/browser/persistent-threads.spec.mjs` with the implementation.
3. **Distinguish a server restart from a terminal closing during the same boot.**
   - The server records lifecycle changes for shared threads, even with no browser connected. Rules A and B below apply only to legacy browser records and clients connected to older servers. A browser must never overwrite a shared choice because a tab disappeared from its local view.
   - `reconcile()` writes `place: "top"` with `{ tabId, boot }` for every stable live top conversation. Naively honoring `entry.place === "top"` for all saved rows would resurface `/new` predecessors, externally closed tabs, and partial-delete survivors into the top list.
   - **Rule A — Authoritative same-boot live snapshot observation (`noteLiveSnapshot`):** Whenever `refreshTabs()` receives an authoritative live snapshot within the **same** `historyBoot` (`!historyChanged && historyBoot && snapshotComplete`), call `sessionOrganization.noteLiveSnapshot(liveRefs, { boot: historyBoot })`. Any stored entry with `entry.tabId && entry.boot === boot` that no longer matches any current live ref in `liveRefs` has `tabId`/`boot` stripped and—if it retains a durable `sessionId` or `path`—is marked `place = "settled"`; if it was a **tab-only entry** (no `sessionId`, `path`, or `draftId`), **drop the entry** so an identity-less object is never serialized (which would fail `decodeEntry()` and brick `readRecord()` on reload). Update `historyBoot` from the response *before* invoking `noteLiveSnapshot` so a boot change never triggers same-boot settlement.
   - **Rule B — Saved-row reconciliation fallback (`reconcile`):** When `reconcile()` sees `row.kind === "saved"` matching an entry that still has `entry.tabId` (and was **not** matched by a `live` row in the same pass):
     - If `boot && entry.boot === boot`: the terminal ended while this server boot stayed running -> set `entry.place = "settled"` and delete `entry.tabId` and `entry.boot`.
     - If `!boot || entry.boot !== boot`: the terminal was lost with a previous server boot (`SIGINT`, crash, `/api/shutdown`, failed restore) -> preserve `entry.place` (`"top"` stays `"top"`) and delete `entry.tabId` and `entry.boot`.
   - **Saved-row live deduplication:** Match `savedSessionIsLive(session)` by canonical path when the tab has a known path (`sameSessionPath(tabPath, session.path)`), falling back to `sessionId` **only** when `!tabPath && Boolean(session.id && tab.sessionId === session.id)` (matching `sessionRefsMatch` at `session-organization.mjs:55-58` so distinct files sharing a session ID are never hidden), and never apply Rule B to an entry that a `live` row already matched in the same `reconcile()` pass.
   - **Strip stale `tabId`/`boot` on explicit saved mutations and Undo restore (never leaving identity-less entries):**
     - Whenever `tabId`/`boot` are stripped from any entry, drop the entry if `!entry.sessionId && !entry.path && !entry.draftId` (invariant: every persisted entry always has a valid identity).
     - In `unsettle(ref)` and `settle(ref)`: when `!normalized.tabId` (saved row action), delete any stale `entry.tabId` and `entry.boot` on the matched entry so subsequent reconciles in the same boot preserve the explicit saved placement.
     - In `restore(ref, snapshot)`: strip any stale `tabId`/`boot` from the decoded snapshot before calling `learn(entry, ref)` (dropping if neither snapshot nor `ref` yields a valid identity), update `reopenClosedTerminalTab(tabId)` (`app.js:20934-20939`) to return the reopened tab object, and pass `sessionRefForTab(reopenedTab) || entry.ref` in `closeTerminalTabs` Undo (`app.js:21075-21078`) so a superseded `refreshTabs()` cannot re-settle the restored conversation.
   - If a live delete stops the terminal but leaves the conversation on disk, the server settles it and clears the pin. Reconcile the partial result in `app.js:19960-19964` on every connected device.
   - **Legacy upgrade.** Old clients automatically recorded `top` for live tabs. A stale `tabId` from an earlier boot cannot distinguish an explicit choice from an abandoned tab. For these ambiguous non-live entries, preserve pins, drop tab-only orphans and treat surviving conversations as Settled. Keep explicit saved placements without stale tab IDs. Never apply this rule to a shared record.
   - A browser connected to an older server can miss a same-boot close if the server restarts before the next poll. Test the shared store with this sequence so the server preserves the correct result even in Classic and top-tab layouts.
4. **Keep launch-on-Resume with snapshot-first paint and placement preservation.**
   - Clicking a saved row (`top`, `settled`, or `pinned`) continues to call `POST /api/tabs/history` with `includeSnapshot: true` and `deferPrime: true`, showing the transcript immediately while Pi primes in the background.
   - Opening a saved row preserves its current placement and pin. Disable its local action button while `openingSession === session.path`. A change from another device during Resume takes precedence over the state captured before opening.
   - Keep server-side `includeSnapshot: false` support for cached older clients (`tests/settled-cold-open.test.mjs:324-328`).
5. **Fix the existing v1 disk cache without changing the catalog entry wire shape.**
   - Remove the invalid `typeof meta.hasMessages === "boolean"` check in `isValidCachedScanMeta()` and strictly validate the scanner's actual fields (`path === file`, non-empty `id`, non-empty absolute `cwd`, string `title`, optional valid ISO/parseable `modified`, finite numeric `sortTime`, or non-empty absolute `missingFolderCwd` sentinel, or `null`). Keeping `HISTORY_CACHE_VERSION = 1` preserves `tests/session-history.test.mjs:45` and lets existing on-disk v1 caches warm-hit immediately.
6. **Separate scan I/O completeness from missing-folder hidden sessions.**
   - Reserve `complete: boolean` on `GET /api/tabs/history` strictly for **I/O scan integrity** (`false` when the sessions root is missing/unreadable, `readdir`/`stat`/`open`/`realpath` fails with non-`ENOENT`, a read is short/interrupted, or an inode changes mid-read; `true` when the root directory enumerates cleanly, including an empty directory). Never negative-cache interrupted reads.
   - Return `hiddenPaths: string[]` (canonical paths of valid existing `.jsonl` files omitted solely because their working folder is currently missing) alongside `sessions` and `complete`.
   - In `pruneSessionOrganization()`, include `hiddenPaths.map(path => ({ path }))` in `refs` and pass `savedComplete: historyComplete === true`. This protects pins and `top` placement on temporarily unmounted drives **without** letting permanently deleted worktrees (e.g., 456 entries on a real dev host) disable pruning forever. Explicit UI deletion continues calling `sessionOrganization.remove()` immediately.

## State transition contract

| Action / Event | Resulting placement | Pi process |
| --- | --- | --- |
| Pin or Unpin a live or saved thread | All devices show the same pin order. Unpin reveals the current placement. | Unchanged |
| Unsettle `saved/settled` | `saved/top` (pin preserved if any) | None |
| Settle `saved/top` | `saved/settled`, clears pin | None |
| Open / Resume `saved/top` | `live/top`, preserves pin | Start or reuse one (`includeSnapshot: true`, `deferPrime: true`) |
| Open / Resume `saved/settled` | `live/settled`, preserves pin | Start or reuse one (`includeSnapshot: true`, `deferPrime: true`) |
| Settle or Unsettle idle `live` | Updates `place` (explicit Settle clears pin) | Retain |
| New work, pending input, or newer completion | Wakes settlement -> `working` or `top` | Retain |
| `/resume` or fork from a live tab (`bin/pi-webui.mjs:10535-10649`) | Source tab stays live with its placement; new tab opens | Both live |
| Close terminal / group close / Classic `×` | `saved/settled` (if file survives), clears pin | Stop (Undo restores prior entry + reopens) |
| `/new` in-place replacement, external close, or partial live-delete stop in the same boot | Server settles the surviving predecessor. Explicit close and partial delete also clear its pin. | Old conversation has none |
| Server restart without retained tabs (`SIGINT`, crash, `/api/shutdown`, failed restore) | `saved` with remembered `place` (`top` stays `top`) and pin | None |
| Server restart with retained tabs (`SIGTERM`, `/api/restart`) | Reconciles live identities, updates `boot` | Reattach via supervisor |
| New browser, device or address on the same server | Use the shared pin and placement. Only a saved row with no shared choice defaults to Settled. | Unchanged |
| Successful deletion | Remove only the deleted conversation's choices on every device | No restart |

## Implementation plan

### Phase 1. Repair the history cache, share startup scans and track scan completeness

**Files:**
- `pi-package-webui/lib/server/session-history.mjs`
- `pi-package-webui/lib/server/session-history-scanner.mjs`
- `pi-package-webui/bin/pi-webui.mjs`
- `pi-package-webui/tests/session-history.test.mjs`

**Changes:**
1. **Strict `isValidCachedScanMeta(meta, file)`** (`session-history.mjs:98-131`):
   - Accept `null`.
   - Accept missing-folder sentinels only when `typeof meta.missingFolderCwd === "string" && meta.missingFolderCwd.length > 0 && path.isAbsolute(meta.missingFolderCwd)`.
   - Otherwise require `meta.path === file`, `typeof meta.id === "string" && meta.id.length > 0`, `typeof meta.cwd === "string" && meta.cwd.length > 0 && path.isAbsolute(meta.cwd)`, `typeof meta.title === "string"`, `(meta.modified === undefined || (typeof meta.modified === "string" && Number.isFinite(Date.parse(meta.modified))))`, and `typeof meta.sortTime === "number" && Number.isFinite(meta.sortTime)`. Drop the erroneous `hasMessages` check.
2. **Accurate completeness + `hiddenPaths` + safe read failure handling in `scanSessionHistory()`** (`session-history-scanner.mjs:22-51, 82-165, 199-283`):
   - Accept optional `onIncomplete` and `onHiddenPath` callbacks (keeping `scanSessionHistory()`'s array return signature unchanged for all existing callers).
   - Distinguish clean empty directory vs missing/unreadable root (`realpath(root)` failure -> call `onIncomplete()` and return `[]`).
   - Do not silently swallow non-`ENOENT` errors in `readdir`, `realpath`, `stat`, or `open` — call `onIncomplete()` on filesystem I/O failures (`Boolean(error?.code) && error.code !== "ENOENT"`, e.g., `EACCES`, `EIO`, `EMFILE`, `ELOOP`) and on mid-read inode replacement (`current.dev !== stats.dev || current.ino !== stats.ino` at `:242`). Handle untyped `"Invalid session header"` errors from `applyLine()` (`:59-60`) inside `readMetadata()` (returning `null`) so a single non-session `.jsonl` file cannot permanently set `complete: false`.
   - In `readMetadata()`: return a distinct internal `INCOMPLETE_READ` symbol (not `null`) on short reads (`:93`, `:135`) so the caller invokes `onIncomplete()` and **never** writes `meta: null` into `scanCache`.
   - Whenever a valid `.jsonl` file is omitted solely due to a missing working folder (cached `missingFolderCwd`, header check `:142-144`, or final folder check `:275-280`), invoke `onHiddenPath(file)`.
3. **Coalesced `listCatalog()`, safe invalidation on tab close, and startup warmup** (`session-history.mjs:165-309`, `bin/pi-webui.mjs:11343-11352, 12789-12798, 14512`):
   - Accept optional `onFileScan` in `createSessionHistory()` and forward it to `scanSessionHistory()`.
   - Add `listCatalog()` returning `{ sessions, complete, hiddenPaths }` (keeping `list()` returning `sessions` for backwards compatibility).
   - Coalesce concurrent `listCatalog()` calls **only** when an in-flight scan has `inFlightGeneration === mutationGeneration`; if `mutationGeneration` advanced since the in-flight scan started, chain a fresh scan after it (preserving `MAX_SCAN_ATTEMPTS` and ordered `diskSaveChain` writes).
   - In `closeTabsRequestData()` (`bin/pi-webui.mjs:11343-11345`), call `sessionHistory.invalidate(report.closedSessions.map(item => item.sessionPath).filter(Boolean))` **before** `bumpHistoryVersion("closed")` (note `invalidate()` increments `mutationGeneration` even when the path list is empty, preventing a post-close GET from coalescing onto a pre-close scan under the new `historyVersion`).
   - Kick off `void sessionHistory?.warm().catch(() => {})` right beside `prewarmCriticalStaticAssets()` (`bin/pi-webui.mjs:14512`) so disk-cache loading + scan overlap with `initializeNativeAdmission()`, `optionalFeatureAuditCoordinator.recheck()`, and `createInitialTabs()`. Store a one-shot handoff of that completed warmup (`warmupResult` + `warmupGeneration`) that satisfies the first `listCatalog()` call if `warmupGeneration === mutationGeneration` and age `< 5 s`, then clears immediately (and clears on any `invalidate()`).
   - Return `complete` and `hiddenPaths` in `GET /api/tabs/history` (`bin/pi-webui.mjs:12789-12798`).
4. **Low-risk startup probe parallelization** (`bin/pi-webui.mjs:1649-1683`):
   - Parallelize `npmGlobalNodeModulesRoot()` and `bunGlobalNodeModulesRoots()` via `Promise.all` inside `optionalPackageNodeModulesRoots()` (and invoke `bun pm bin -g` directly without the redundant `bun --version` pre-spawn, treating `ENOENT`/non-zero exit as Bun unavailable), preserving `optionalFeatureStartupReady` semantics unchanged.

### Phase 2. Store and sync sidebar choices on the server

**Ownership and identity**

- Implement the store in `pi-package-webui/lib/server/`. Save versioned JSON under the profile's private `webui` directory, scoped to the canonical session root and catalog mode. Keep it separate from the disposable history cache and the 32 KiB interface layout request. Rebuilding the cache or switching `--session-dir` must never reset or mix choices.
- Resolve a saved conversation by canonical path **and** session ID. Use the server's matching live tab identity, scoped to its boot and creation, before first save. Move the choice to the durable identity once the file is verified. A path reserved for a blank tab is insufficient. Rebind retained tabs on restart and discard transient identities that have no surviving tab or conversation. Never transfer a choice to a replacement file with a different ID.
- Store placement, the activity mark used to wake a settled thread, server-assigned pin order and a per-thread revision. Use the lock and atomic write pattern in `lib/server/settings-store.mjs`. Validate size and version before writing. Preserve unreadable or newer data, report the error and keep the last good view. Acknowledge and notify other devices only after persistence succeeds.

**Read and update the shared state**

- In `bin/pi-webui.mjs` and `lib/server/route-policy.mjs` add authenticated `GET` and `PUT /api/session-organization` with no active tab required. Use the same remote access rules as interface preferences. Keep rename and delete permissions unchanged. Advertise support and a catalog identifier in `GET /api/tabs`. Preserve existing behavior for OMP and `--no-session`.
- Return compact shared choices with a monotonic organization revision, boot identity and catalog identifier. Accept bounded batches of explicit actions with expected thread revisions. Validate each target against the current server catalog or live tabs. Reject unknown, replaced or out-of-scope targets. Exclude draft data, transcript text and full browser snapshots from the contract.
- Serialize changes under the store lock. Each action updates only the intended fields. Preserve unrelated edits and allocate pin order on the server. Reject stale changes to the same thread with `409`, return current state, and let the user retry against that state. Never replay a stale write automatically. A lost response must be resolved by reading the current revision before retrying.
- Publish the new organization revision through `broadcastServerEvent` after a commit. Keep it independent of `historyVersion`. Moving a row must never rescan JSONL files, reload the entire history catalog or fetch messages. A version check with no changes returns no rows.

**Lifecycle and recovery**

- Apply the transition table on the server for first save, new activity, replacement, close, Undo and deletion. Record top placement for new live conversations and preserve placement on Resume. Check current work and input before accepting Settle. Use completion serials within a boot and durable activity across restarts. Prevent stale Undo from replacing a newer choice.
- Distinguish deliberate closure from server shutdown. Settle only successfully closed threads during group close. Preserve choices through `SIGINT` and reattachment. If saving organization fails after a stop or delete, report the partial outcome and reconcile metadata without repeating the stop or delete.
- Prune shared state only from authoritative server evidence. Require complete current live and saved catalogs, protect `hiddenPaths` and skip pruning on partial or failed reads. Confirmed deletion can remove that identity immediately. Browser pruning affects only local data.

### Phase 3. Update the sidebar, reconnect and bound background work

**Files:**
- `pi-package-webui/public/session-organization.mjs`
- `pi-package-webui/public/app.js`
- `pi-package-webui/tests/session-organization.test.mjs`
- `pi-package-webui/tests/session-sidebar-actions.test.mjs`
- `pi-package-webui/tests/session-history-version.test.mjs`
- `pi-package-webui/tests/tab-metadata-ordering.test.mjs`
- `pi-package-webui/tests/browser/persistent-threads.spec.mjs`
- `pi-package-webui/tests/browser/session-history-actions.spec.mjs`

**Changes:**
1. **Sync the browser with the server.**
   - Read organization alongside the initial catalogs, keyed to the server's catalog identifier and boot. Apply shared choices before first-visit defaults. Keep rendering and transcript startup independent of network writes. A failed read must never seed the server with defaults.
   - Use `pi-webui-session-organization-v1` as an upgrade source. Capture it before first-visit reconciliation, normalize legacy orphans on a copy and import only verified matches in bounded batches. Preserve relative pin order. Seed only fields with no existing server decision. Explicit unpins and clears count as decisions, so a second browser cannot undo them. Skip unavailable or newer records. Mark migration complete per browser and catalog only after acknowledgment. Interrupted imports must be safe to resume.
   - Apply explicit actions immediately and send them in order per thread. Cover row menus, inline controls, group pin and settlement actions, Unpin all and promotion of a pinned draft to a real tab. On failure, show which change did not sync and offer retry after refreshing server state. A client with denied browser storage must still read and write shared choices.
   - Ignore replies from older requests, boots or catalogs. Apply newer revisions without sending them back. Coalesce reads on startup, reconnect, foreground return and revision events. If a boot changes or a new thread is missing locally, refresh the corresponding catalog. Leave the receiving device's focus, active thread and unsent text intact.
   - `connectEvents()` requires a tab, and `session-attention-scheduler.mjs` skips zero tabs and one idle tab. While visible without a working event stream, check just the organization revision on the existing idle cadence, with one request in flight, a timeout and capped backoff. Stop on hide, teardown or stream recovery. Catch up on stream open even if the last event was missed.
2. **`session-organization.mjs` placement, live-snapshot tracking, restore safety, and bucketed indexing.**
   - Project synchronized rows from the server's choices plus pending local actions. Limit the browser's own settlement, seeding and cleanup rules below to legacy or provisional records. Rendering must never write shared state.
   - **Multi-valued candidate index helper** for `reconcile()`, `prune()`, and `noteLiveSnapshot()`:
     - Maintain `Map<string, number[]>` buckets for `draftId`, `sessionId`, normalized `path` (normalize case and separators only when matching the drive/UNC regex from `sameSessionPath`), and `${tabId}\0${boot}`.
     - Resolve a ref by gathering all candidate indices from applicable buckets, filtering with `sessionRefsMatch(entries[i], ref)`, and picking the **minimum** matching index (preserving exact `entries.findIndex` semantics).
     - Whenever `learn()`, `ensure()`, or `tabId`/`boot` stripping mutates an entry inside `reconcile()`, update the temporary index buckets in place.
   - **`noteLiveSnapshot(liveRefs, { boot })`:** When `boot` is valid, find every stored entry carrying `entry.tabId && entry.boot === boot` that matches no ref in `liveRefs`. If the entry has no `sessionId`, `path`, or `draftId` (tab-only entry), **remove it**; otherwise delete `entry.tabId` and `entry.boot` and set `entry.place = "settled"` (single batched persist if anything changed).
   - **`reconcile(rows, { boot })`:**
     - Track entry indices matched by `row.kind === "live"` rows in this pass.
     - For `row.kind === "saved"`:
       - If matched `entry` still has `entry.tabId` and was **not** matched by a live row in this pass: if `boot && entry.boot === boot`, set `entry.place = "settled"`; always delete `entry.tabId` and `entry.boot` and mark `dirty = true`.
       - Set `section = entry?.place === "top" ? "top" : "settled"`.
   - **`unsettle(ref)` and `settle(ref)`:** When `!normalized.tabId`, delete any stale `entry.tabId` and `entry.boot` on the matched entry.
   - **`restore(ref, snapshot)`:** Strip any stale `tabId`/`boot` from the decoded snapshot before `learn(entry, ref)`; if neither the stripped snapshot nor `ref` provides a valid identity, remove/omit the entry rather than storing an identity-less object.
   - Run `settleOrphanedLegacyLiveEntries` on the captured v1 data only after obtaining a complete live snapshot and the server's existing choices. Defer hidden matches until they can be verified. Keep migration progress separate from both v1 records and scoped to this catalog.
3. **Render saved rows and preserve placement on Resume in `public/app.js`.**
   - Maintain a `savedSessionsByPath` `Map` (keyed by Windows-normalized path matching `sameSessionPath`) rebuilt whenever `savedSessions` changes (`:19265`, `:20226`) for `O(1)` `savedSessionForPath()` lookups, and index live tab paths (and pathless live tab session IDs) in `Set`s inside `visibleSavedSessions()`.
   - Update `savedSessionIsLive(session)` (`:19018-19020`) to match by `sameSessionPath(tabPath, session.path)` when `tabPath` is present, and fall back to `Boolean(session.id && tab.sessionId === session.id)` only when `!tabPath` (matching `sessionRefsMatch` at `session-organization.mjs:55-58`).
   - `renderSessionShelves()` (`:19427-19479`): render `projection.top.filter(item => item.row.kind === "saved")` flat in `sessionShelves.slots.top` **after** live rows/groups and subagent groups, never capped by `historyLimit`. Keep `historyLimit` and `counts.settled` scoped to `projection.settled` saved rows.
   - `renderSavedSessionRow(session, item)` (`:19363-19384`): derive `settled = (item?.section ?? "settled") === "settled"`.
     - When `settled === true`: render existing `Unsettle` button (`dataset.savedUnsettle`, `dataset.settlementAction = "restore"`, disabled while `openingSession === session.path`). Click calls metadata-only `unsettleSavedSession(session)`.
     - When `settled === false` (`top`): render inline `✓` Settle button (class `terminal-tab-settlement-button`, `dataset.settlementAction = "settle"`, `dataset.savedSettle = session.path`, disabled while `openingSession === session.path`, tooltip `"Settle <title>. Move back to Settled."`). Click calls `settleSavedSession(session)` (passes `activityAt: parseActivityTime(session.modified)`, clears pin, focuses Settled destination).
   - `terminalTabControlKey(node)` (`:19984-19988`): recognize `node?.dataset?.savedSettle` -> `saved-settle:${node.dataset.savedSettle}`.
   - `sidebarTargetFor(item)` (`:19536-19544`): set `settled: item.section === "settled"` instead of `true`.
   - Route `runSidebarAction()` and inline controls through the same `settleSavedSession` and `unsettleSavedSession` actions. Send one metadata change through the sync client. Neither action opens the thread.
   - Remove the Unsettle branch from `resumeSavedSession()`. Request `includeSnapshot: true` on open. Reconcile the returned live identity with the latest pin and placement, including updates received while opening. Never issue an implicit Settle or Unsettle on Resume.
   - Have `reopenClosedTerminalTab(tabId)` return the reopened tab. Apply the server's Undo result to its new live reference. Only use the local `sessionOrganization.restore(...)` fallback with an older server.
   - On a partial live-delete failure, refresh the affected thread's shared state. Use the local settle fallback only with an older server.
   - Safe pruning (`:19260-19277`, `:19301-19310`): store `historyComplete = data.complete === true` and `hiddenSessionPaths = Array.isArray(data.hiddenPaths) ? data.hiddenPaths : []`; pass `...hiddenSessionPaths.map(path => ({ path }))` into `refs` and `savedComplete: historyComplete` into `sessionOrganization.prune(...)`.
4. **Refresh the catalog on reconnect and limit inactive command requests in `public/app.js`.**
   - Keep `async function initializeTabs()` with **zero parameters** (preserving `tests/mobile-static.test.mjs:1136` and `tests/workspace-save-load-static.test.mjs:49`!):
     - Track two separate references: one-shot `let pendingStartupCatalog = refreshTabsDuringStartup({ selectStored: true });` (used **only** on first page load) and `let activeStartupCatalog = pendingStartupCatalog;` (retained until the active catalog promise settles, cleared in `finally` only when `activeStartupCatalog === catalogPromise`).
     - Inside `initializeTabs()`: consume `pendingStartupCatalog` once (`const catalogPromise = pendingStartupCatalog || refreshTabsDuringStartup({ selectStored: false }); pendingStartupCatalog = null; activeStartupCatalog = catalogPromise;`), clearing `activeStartupCatalog` in `finally`. Notice reconnects pass `selectStored: false` so `reloadView` / `?tab=` side effects (creating extra blank drafts, resetting `historyLimit`, reverting selection) never replay after initial boot!
     - In `reconcileForegroundState()` (`:48655`): `await activeStartupCatalog?.catch(() => {});` so `pageshow`/`focus` still waits for any in-flight startup or reconnect catalog instead of cancelling `selectStored` via `tabsRefreshSerial`.
     - Both `waitForServerRestart()` (`:48846`) and `retryServerConnection()` (`:9863`) call `await initializeTabs()` and automatically fetch fresh tabs with `selectStored: false`.
   - In `refreshTabs()`, compute `historyChanged` and update `historyBoot` before reconciling the shared revision. Use `noteLiveSnapshot` for local fallback only when `!historyChanged && historyBoot && snapshotComplete`. Update the VM harnesses in `tests/session-history-version.test.mjs` and `tests/tab-metadata-ordering.test.mjs` for these helpers.
   - In `noteServerBootIdentity()` (`:48820-48829`): trigger a fresh `refreshTabs({ selectStored: false })` (if not already in `waitForServerRestart`) so an open page with 0 or 1 idle tab (where `session-attention-scheduler.mjs:35-38` disables automatic polling) still reconciles an external restart without replaying initial selection.
   - In `prefetchInactiveTabCommandCatalogs()` (`:20122-20132`, called from `refreshTabs` at `:20256`, preserving `tests/mobile-static.test.mjs:145` and `tests/browser/session-summary.spec.mjs:282-346`): keep the function and call, skip non-running tabs, defer starting until `startupViewReady`, cap in-flight inactive command fetches to concurrency **2** via a small queue, and **explicitly invoke `prefetchInactiveTabCommandCatalogs()` inside `initializeTabs()` right after `await refreshAll(tabContext)` (`:21169`)** so 2-tab reloads populate inactive tab command catalogs immediately after critical startup fetches instead of waiting 10 s for `IDLE_INTERVAL`.

### Phase 4. Document shared and local choices

- Keep [the sidebar checklist](webui-session-sidebar.md) aligned with the sync and Unsettle behavior.
- In `pi-package-webui/README.md`, show how to pin a saved thread on desktop, find it pinned through `/remote` on a phone and move it back to Settled from either device without starting Pi.
- In `pi-package-webui/TECHNICAL.md`, explain who shares the sidebar, the profile and catalog boundary, local drafts and expansion, upgrade behavior, older clients, storage errors and retry. Update the top list, Settle/Unsettle and saved-row loading guidance.
- In `pi-package-webui/DEVELOPMENT.md`, update the shelf and organization sections, history cache validation, `complete` and `hiddenPaths`, warmup, Resume, route access, sync revisions, migration, recovery and test coverage.

## Explicitly deferred (non-goals for this change)

- Sync between separate WebUI servers, draft content, selection and shelf expansion. No SQLite dependency is needed for the proposed store.
- **Process-free read-only conversation preview on click:** Clicking a saved row continues using `readSavedSessionSnapshot` + `deferPrime: true` (instant transcript paint, single Pi spawn for the chosen row).
- **Seeding `tab.messagesCache` from disk snapshots:** `refreshAll()` already runs `/api/messages?snapshotDigest=...` off the critical paint path when `hasProvisionalTranscript` is true; keeping Pi's authoritative `get_messages` check prevents stale transcripts if extensions mutate messages on load.
- **Wire pagination / active-vs-settled endpoint split:** Warm catalog scans take ~23–25 ms on 2,094 files and `JSON.stringify` + brotli takes ~4.7 ms (~172 KB wire); revisit only if measured transfer/parse regresses at 5,000+ sessions.
- **Skipping `realpath()` in `discover()`:** Measured at only ~5.9 ms total across 2,094 real files and explicitly deferred in `plans/planned/webui-session-sidebar.md:66` to preserve symlink containment.
- **Moving `optionalFeatureAuditCoordinator.recheck()` off `startupProbeReady`:** Preserves `createInitialTabs` exclusion and `POST /api/tabs` / `GET /api/health` readiness contracts.
- **Merging saved rows into live folder groups** or **restoring live tab order after non-preserving restarts**.

## Verification and acceptance gates

All tests below must fail against the unpatched behavior where applicable and pass after implementation:

1. **Disk cache, coalescing, and scan completeness (`tests/session-history.test.mjs`):**
   - Strengthen `:508-560` using `onFileScan` to assert **0 file scans** when a fresh `createSessionHistory` instance reloads an unchanged cache, **1 file scan** after editing 1 file, clean recovery on corrupt JSON, and rejection of malformed-but-parseable cache rows (`missingFolderCwd: ""`, relative `cwd`, empty `id`, mismatched `path`, missing/NaN `sortTime`).
   - Test shared concurrent `listCatalog()` coalescing at the same `mutationGeneration`, warmup one-shot handoff, and forced rescan when `invalidate()` (including empty-path `invalidate([])` from tab close) advances `mutationGeneration` mid-scan (deterministic scan barrier).
   - Test `complete: true` on a clean non-empty or empty root (and when a single malformed non-session `.jsonl` file is skipped), `complete: false` on missing root / non-`ENOENT` I/O failure / short read / mid-read inode swap (with zero negative-caching of interrupted reads), and `complete: true` + populated `hiddenPaths` when a working folder is missing.
2. **Organization unit & differential tests (`tests/session-organization.test.mjs`, `tests/session-sidebar-actions.test.mjs`):**
   - Update `tests/session-organization.test.mjs:81` to test unknown saved (`settled`) vs persisted `place: "top"` saved rows.
   - Live `top` in boot `b1` -> `saved` in boot `b2` stays `top` across fresh instances and `b3`, with `tabId`/`boot` stripped.
   - Live `top` in boot `b1` -> `saved` in same boot `b1` (both via `noteLiveSnapshot` and `reconcile`) moves to `settled` with `tabId`/`boot` stripped; explicit `unsettle` on that saved row keeps it `top` across further reconciles in `b1`.
   - Tab-only unsaved entries (no `sessionId`/`path`) orphaned in `noteLiveSnapshot()`, `settleOrphanedLegacyLiveEntries()`, or `restore()` are **dropped** (never serialized without identity), and the resulting `localStorage` record reloads cleanly with `persistence.ok === true`.
   - Same-pass live + saved match (live row without `sessionFile` yet + saved row matching by `sessionId`) never settles the live conversation; distinct files sharing a `sessionId` when both paths are known are not hidden by `savedSessionIsLive()`.
   - Explicit `settle` on a saved `top` row moves to `settled` and clears any pin; saved `top` row opened in a new boot with `legacySettled: true` stays `top`.
   - `restore()` strips stale `tabId`/`boot`; one-time legacy upgrade pass settles old orphaned durable `tabId` entries and drops tab-only ones while preserving pins and current-boot live tabs; v1 rollback readability verified.
   - `prune()` preserves `hiddenPaths` when `savedComplete: true` while pruning genuinely deleted files, and preserves all saved entries when `savedComplete: false`.
   - **Differential test** comparing bucketed `Map` lookup against linear `findIndex` across colliding `sessionId`/different `path`, path-only entries learning `sessionId`, Windows path normalization, lowest-index precedence, and in-call `learn()`/`ensure()` mutations, plus a match-call complexity assertion (no flaky wall-clock unit assertion).
   - Add top-saved menu test in `tests/session-sidebar-actions.test.mjs:41-43` expecting `open, pin, settle, ---, delete` (no `close`).
3. **Static, VM-harness & browser integration tests (`tests/mobile-static.test.mjs`, `tests/workspace-save-load-static.test.mjs`, `tests/session-history-version.test.mjs`, `tests/tab-metadata-ordering.test.mjs`, `tests/browser/session-summary.spec.mjs`, `tests/browser/persistent-threads.spec.mjs`, `tests/browser/session-history-actions.spec.mjs`):**
   - Verify `tests/mobile-static.test.mjs` (lines 145 & 1136), `tests/workspace-save-load-static.test.mjs` (line 49), `tests/session-history-version.test.mjs`, `tests/tab-metadata-ordering.test.mjs`, and `tests/browser/session-summary.spec.mjs` (lines 282–346, plus an explicit assertion that an inactive running tab's `/api/commands` is fetched post-startup without a second `refreshTabs()`) stay green.
   - Update `persistent-threads.spec.mjs:38-73`: Unsettle on a saved row moves it to top with **0 `POST /api/tabs/history` requests**, **0 Pi starts**, unchanged active selection and draft, and focus on the moved row; clicking it paints snapshot, transitions to live `top` with 1 Pi start, and stays `top` after reload; clicking a settled saved row still stays settled (`:15-36`).
   - Inline `✓` Settle on a top saved row moves to Settled; menu omits `Close terminal`; Rename and Delete work on top saved rows with zero live tabs.
   - **External non-preserving restart (`SIGINT`/stop+start):** Unsettle a saved row and a live tab, restart server with 0 retained tabs:
     - Page reloaded: Saved rows in top, Settled count excludes them, 0 Pi starts.
     - Page left open (after an initial reload, to catch `reloadView` replay) with 0 or 1 idle tab -> recover via **Retry connection** and via boot-identity change: fresh `/api/tabs` loaded with `selectStored: false`, no extra blank draft created, no `"The server changed while loading saved sessions"` error, Saved rows in top, 0 Pi starts.
   - **Startup `pageshow` race & preserving restart (`/api/restart`):** `pageshow` during in-flight startup still waits on `activeStartupCatalog` and preserves `?tab=`/`reloadView` selection; retained live tabs keep `top`/`settled` placement and `waitForServerRestart` fetches fresh `/api/tabs` without replaying initial selection.
   - **Same-boot removal & Undo & partial delete:** `/new` in a top tab and external `POST /api/tabs/close` leave predecessor in Settled; `/resume` and fork keep source live; pinned quick-close -> Undo restores placement & pin; partial live-delete failure settles and clears pin.
   - **Layout round trip & missing-folder recovery:** Classic/top-tabs round trip and missing -> restored project folder preserve `top` placement.
4. **Two-device sync on a disposable server.**
   - Extend `tests/route-policy.test.mjs` and add store tests for identity, migration and conflicts. Use `tests/browser/persistent-threads.spec.mjs` for the following round trips against a real server.
   - Use independent desktop and phone browser contexts with separate storage and different origins. Exercise authorized remote access. With zero live tabs, Unsettle a saved thread on desktop, pin it, then pin another. Both devices must show the same order without a manual refresh. Unpin the first on the phone and confirm it stays Unsettled on both. Pin it again, then Settle it from the phone. Both must show it once in Settled with no pin. Verify counts and preserve each device's selection, composer focus, drafts and expansion.
   - Repeat with a live thread, one idle tab, an active stream and no stream. Verify group actions, first save of a pinned draft, wake on activity, close, partial failure, Undo and deletion. Test a remote change arriving during Resume. Inspect sync traffic for draft data and unintended writes during rendering.
   - Disconnect one browser, change a pin and placement from the other and reconnect. Check foreground recovery, out-of-order replies and a missed event. Restart with and without retained tabs. A fresh browser with empty storage must recover both pinned and unpinned placements, including after the first client clears its browser data.
   - Upgrade two browsers with conflicting v1 choices. Interrupt an import, retry it, and verify an older pin cannot undo a later Unpin or Settle. Test denied local storage, a newer store version, a failed atomic write and a lost acknowledgment. No failure may silently reset choices or replay a stop or delete.
   - Cover concurrent changes to different threads and stale writes to the same thread. Verify profile and session-root isolation, duplicate IDs on different paths, replacement files, authorization failures and unchanged local-only permissions for rename and delete. Check legacy clients and servers.
5. **Compare performance before and after on the 2,000-file fixture and the original session catalog.**
   - Fresh restart `sessionHistory.listCatalog()`: `< 30 ms` warm cache hit (down from ~3,032 ms), `0` file scans.
   - Unsettle 10 saved rows while delaying sync responses. Verify immediate local rendering, eventual agreement on the other device, zero Pi starts, zero history opens and no extra history scans. Check for bounded metadata requests and no polling once the stream resumes.
   - Inactive-tab command prefetch: max 2 concurrent in-flight `/api/commands` requests, deferred off startup critical path.
6. **Documentation and repository checks.**
   - Independently review shared persistence, remote access and the v1 migration before shipping. The prior council review covered browser-local storage.
   - Run `git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'` and check relative links across `README.md`, `TECHNICAL.md`, and `DEVELOPMENT.md`.
   - Run focused Node + Playwright suites through `t3-build`.
