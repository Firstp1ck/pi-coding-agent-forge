# Development guide: Pi Web UI

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Managed startup API

`lib/rpc-supervisor-client.mjs` exports `prepareWebuiStartup`, `attachWebuiStartup`, `consumeWebuiStartupEnvironment`, and `WEBUI_STARTUP_CLEANUP_TIMEOUT_MS`. Integrations use `prepareWebuiStartup({ agentDir, port, environment? })` before spawning HTTP. It discovers or starts the detached supervisor without attaching a controller, then returns an in-memory handle with public `id` and `environment()`, `commit(health)`, and `cancel()` methods.

```js
const childEnvironment = { ...launchEnvironment, PI_CODING_AGENT_DIR: agentDir };
const startup = await prepareWebuiStartup({ agentDir, port, environment: childEnvironment });
try {
  // Keep the returned environment private. Spawn and health polling must have
  // their own finite bounds; the established companion deadline is 12 seconds.
  child = spawn(node, [webuiEntry, "--port", String(port)], {
    env: { ...childEnvironment, ...startup.environment() },
    detached: true,
  });
  const health = await waitForMatchingReadyHealth(child, port, 12_000);
  const result = await startup.commit(health);
  if (result.status !== "committed") throw new Error(`Startup ${result.status}`);
  releaseOwnedHttpChild(child);
} catch (error) {
  await stopOwnedHttpChild(child);
  await startup.cancel(); // propagate cleanup errors alongside the start error
  throw error;
}
```

Managed RPC children use the resolved scope's `agentDir` as `PI_CODING_AGENT_DIR`, including when reusing a supervisor whose original environment selected another profile. The tab retains that profile binding for replacements after commit or adoption. Supply the remaining child environment with preparation's `environment` option and HTTP's spawn options. A new supervisor inherits that environment; a reused supervisor retains its existing environment apart from the managed child's profile binding. Preparation does not replace a retained host's credentials or other environment values.

The example's spawn/health/termination helpers belong to the integration. Cancellation controls supervisor resources only. The caller owns its HTTP child until commit succeeds and must not swallow commit or cleanup failures. This API alone does not update Remote WebUI's consumer or close its outstanding startup finding.

`environment()` returns a private `PI_WEBUI_STARTUP` envelope. The HTTP entry consumes and removes it before spawning any children. It binds the scope and supervisor incarnation plus a random startup ID, private secret and public readiness nonce. Only the public ID and readiness nonce appear in health, under `startup`. `commit(health)` requires `ok: true` and both exact public values. The supervisor also requires its attached startup controller to have sent `startup_ready` after initial tab restoration. The supervisor probes each provisional child owned by this startup with native `get_state` within a shared 5-second budget. A retained tab whose backend has stopped remains available in the reopened Web UI. Only a successful response proves readiness. It retains exact tab/child identities and commit synchronously refuses changed or exited children, new unproven resources, or unfinished resource work. Intentional empty starts need no native response. A forged or unrelated health response alone cannot commit a pending receipt. Committed, adopted and cancelled results are terminal. The public handle shares in-flight cancellation and caches successful terminal responses; direct transport retries return their terminal status while the record remains, and forgotten records fail authentication.

Protocol 1.4 keeps the authenticated local socket and accepts older 1.x supervisors for reattachment. New and replacement children require a current supervisor so they can receive the server’s absolute settings file as a launch option. Running children retain their original file until reloaded. State and attach responses advertise `startupOwnership: 1`; managed preparation checks it before attachment. New first frames of type `startup_manage` carry request ID, protocol version, scope ID, instance ID, existing supervisor token and action `prepare`, `commit` or `cancel`. Prepare returns a supervisor-generated ID/secret/readiness receipt. Commit/cancel authenticate that receipt. An optional private bootstrap token supplied in the new supervisor's environment establishes which preparation created that supervisor. Until a preparation claims a receipt, the empty supervisor uses the ordinary idle grace period. This lets a late supervisor exit if its caller already timed out. If an unattached receipt expires and its empty supervisor exits, a later commit or cancellation can report `ENOENT` when connecting to the retired socket. Management connections never attach, receive replay, adopt resources or fence a controller. Startup-bound attach adds `startup` and `instanceId`; a settled or already attached receipt is refused before any controller fencing.

`lib/rpc-startup-ownership.mjs` owns volatile receipt records. Resource ownership is assigned to the tab object before the first asynchronous create step and never persisted, inferred from PIDs, or reassigned from a pre-existing tab. A different controller atomically adopts pending resources before fencing the prior controller. Unattached prepared receipts remain usable but lose any claim over an adopted supervisor. Commit releases provisional ownership. Cancel atomically marks its receipt cancelling before awaiting resource work. Tab FIFO admission and the final pre-spawn check reject cancelled work; accepted in-flight create/replace/configuration operations remain in the receipt's work set until settled. Cancellation waits that set and then stops only its still-owned tab children in parallel. A pending startup cannot replace or close a retained tab until commit, so cancellation cannot strand a replacement of pre-existing work. Attach and handoff snapshots exclude cancelling and cancelled provisional tabs, so a later HTTP controller cannot restore them while their child exits. Adopted or committed controllers continue normal resource operations.

A bootstrap-created supervisor refuses resource creation until `startup_configure` registers the native update roots already established by HTTP startup. Configuration also forwards the HTTP server's scope-bound loopback recovery URL. RPC children receive the existing derived recovery credential, and both private startup environment keys are removed. It uses the same participant registration, fence acknowledgements and `assertEffectAdmission` checks as direct startup. Replacement under an update retains the existing durable restart authorization. Old direct clients can still attach; if they reach an unconfigured prepared host, resource creation fails closed.

The supervisor only retires under its startup receipt when every tab belongs to that receipt, no other pending receipt exists and no foreign controller has adopted the host. It first blocks new attachment, waits child exits, persists the result, removes its own incarnation's state, unregisters update admission, then closes its listener once. Already-admitted management waiters each receive the shared result before their connections close. It never routes cancellation through scope shutdown. Exact child exit failures retain the tab and cancelling record and return an explicit cleanup error. The work deadline is 8 seconds; client connection plus response budgets total at most 12.5 seconds. A timed-out asynchronous filesystem step must still pass the cancellation guard before it can spawn a child. Retried cancellation cannot claim another tab or successor incarnation.

At most 128 active and terminal records are retained. Terminal records are evicted first; random supervisor-issued identities cannot be registered again through commit/cancel. Outstanding capacity fails closed. Disconnection never commits. An unattached preparation expires after 12 seconds: it becomes cancelled and releases its empty-host keepalive, allowing the normal 1.5-second idle grace. Attachment clears this lease; it never expires claimed work or stops another controller's retained resources. Expired handles cannot attach and report cancelled on settlement while their record remains. No receipt secret appears in argv, health, event replay, journal, or persisted tab/session metadata. Both private startup environment keys are stripped from RPC child environments; the public isolated-probe flag remains available for contributor checks.

`tests/rpc-startup-corrections.test.mjs` covers profile binding on new/reused hosts, cancellation-before-attach with a usable retained sibling, concurrent public and independent transport cancellation, exited/silent/changed backend refusal, empty success, and lost preparation replies with concurrent adoption.

`tests/rpc-startup-ownership.test.mjs` exercises the real authenticated detached supervisor, concurrent receipts, retained tabs, commit/replay, wrong capability/incarnation, refusal before attachment, burst creation, replacement/adoption races, capacity eviction and explicit cleanup failure. Resistant-child probes need a private PID/mount/network namespace with loopback only and an init/reaper. Execute through the host's resource limiter with private HOME/XDG/TMPDIR and isolated update coordination. Observe product cleanup before namespace teardown. The separate retained Remote timeout recipes remain historical failure evidence; consumer integration and independent review are separate gates.

## Pi and OMP boundary

`--agent pi|omp` is explicit and defaults to Pi. `lib/agent-backend.mjs` validates selection, chooses the state root and constructs OMP RPC arguments. `--pi` remains the executable override. Pi retains its canonical runtime validation, curated discovery and launcher migration. OMP bypasses Pi runtime pointers and leaves resource admission to OMP, adding only the browser helper and summary extension. The OMP manifest replaces the Pi manifest, so both extension resources are listed explicitly.

`lib/server/rpc-transports.mjs` adapts current caller commands before the existing admission gate in direct and supervised clients. OMP uses `get_available_commands` instead of `get_commands`, `get_branch_messages` instead of `get_fork_messages`, and emits `session_settled` instead of `agent_settled`. Completed non-agent `prompt_result` events also settle local extension commands. Native frames remain unchanged in the supervisor's retained stream; the Web UI client normalizes the events it consumes. Pending dialog ownership, admission ordering and supervisor handoff remain in their existing owners.

`lib/webui-helper-core.mjs` is host-neutral. The original `webui-rpc-helper.mjs` entry supplies the Pi runtime and preserves its private queue adapter and user-bash integration. `omp-webui-rpc-helper.mjs` supplies OMP-admitted skills, read-path resolution, native session listing and prompt-block handling. It imports no Pi runtime. `lib/omp-resources.mjs` filters only current skill catalogs and supported provider tool declaration fields. Native-excluded roots are never rediscovered. Disabled skill commands and reads are blocked, including URI and resolved path aliases. Historical explicit skill bodies remain conversation history. A failed policy read handles new input without inference, blocks tool execution, and aborts provider dispatch while removing declaration catalogs. OMP logs hook exceptions and continues, so throwing alone cannot enforce this boundary.

OMP policy refreshes are serialized across provider hooks, tool calls and browser polling. Only session transitions invalidate an in-flight refresh; overlapping reads do not count as policy failures. Unsupported sampling overrides retain the filtered provider declarations, and hidden skill metadata stays intact in prompt and contextual catalog updates. The default suite covers these regressions.

OMP `setActiveTools` is asynchronous. The helper awaits it, preserves host-owned safety tools by provenance, refreshes on session changes and before provider requests, and filters schemas captured earlier by OMP. Native `task`/`eval` cannot enforce Pi reviewer slot contracts and are refused when a reviewer policy is configured or unavailable. OMP queue editing and unsupported session mutations fail before any Pi SDK write. OMP session files are never opened with Pi's migrating `SessionManager`.

`session-summary-core.ts` owns the shared summary behavior. Pi injects `completeSimple` and its TUI renderer; OMP injects its native completion function and `session_settled` event. Node subprocesses launched by the extension use Node on PATH when `process.execPath` is the compiled OMP CLI.

OMP startup skips Pi package discovery and optional-feature migration records. Optional-package routes return 501 and the browser directs users to the native CLI. Clone routes also refuse before sending an unsupported native command.

OMP retains extension dialog continuations across native session resets. The Web UI cancels them before a new session and admits responses only for a pending ID in the selected tab. A response for a retired or other tab's request receives HTTP 409 before it reaches OMP. The real-host probe checks the reset button and slash `/new`, exact cancellation IDs, and retired-response refusal. It also verifies policy-free native eval, configured-policy refusal and settings-read failure/recovery.

Automatic native-settings refresh waits for backend metadata and skips Pi settings under OMP. Supplemental refreshes run concurrently, so relying on the initial Pi default causes an unsupported settings request and an error on startup. The real-host browser probe asserts that OMP startup sends no `/api/settings` request.

### Real-host verification

Run from the repository root through the host build launcher. The real-host probe requires OMP 19.2.1, Chromium and the package's Playwright dependency. It creates an allowlisted environment, disposable HOME/XDG directories and linked fixture resources. Its scripted provider binds only to loopback and performs no inference. The executable override records actual native OMP frames without changing them.

```bash
node pi-package-webui/tests/verify-omp-backend.mjs /absolute/evidence/direct
node pi-package-webui/tests/verify-omp-backend.mjs /absolute/evidence/supervised --supervised --xdg
npm run check --prefix pi-package-webui
npm pack ./pi-package-webui --pack-destination /absolute/artifacts
```

Use a short NVMe `TMPDIR` for supervisor probes because Unix socket paths are bounded. Evidence includes exact commands and allowlisted environments, native RPC frames, scripted provider bodies, browser screenshots, fixture content assertions, server output and statuses. Verify the archived files byte-for-byte against the candidate source. The probe checks native command/prompt/skill discovery, native exclusions, streaming/settlement, tool results, model and effort request fields, resource controls, dialogs/refusal/cancel, persistence/resume, workspace changes and restart. Fake-host suites remain Pi regression evidence, not proof of OMP behavior. External auth, inference, real updates and non-Linux platforms are not exercised by the probe.

## Compact interaction controls

`focused-composer-controls.mjs` projects effective model/effort and busy submission state. `app.js` retains draft, attachment, request-ID and dispatch ownership. Busy normal submissions remain prompt requests with `streamingBehavior`; the UI does not replace that path with direct steer/follow-up calls. Classic controls remain in their original DOM homes.

`nativeSessionChoiceOwner` captures the session lifetime and native-dialog generation. It admits one request at a time and prevents late success/error handlers from changing a replacement session or dialog. Effort uses the server's pending-value response; model changes use the existing native RPC. These pickers do not persist global defaults.

`shell-context-actions.mjs` renders a bounded selection from the same records used by `shell-tools-launcher.mjs`. More actions changes the initial category without limiting full-catalog search. Native slash aliases share one focused entry, and old alias pins resolve to its canonical ID. Dispatch still recomputes target validity and availability.

`shell-attention-inbox.mjs` renders caller-owned snapshots without polling or changing seen state. The adapter moves canonical run controls into the foreground native dialog. The app validates the selected tab lifetime, folder and completion serial, then uses normal tab switching and blocking-request replay. It never constructs response payloads from metadata counts.

Run the `interaction-*` browser specs together with existing focused-shell, session-ownership, launcher and mobile coverage. `native-session-choice-owner.test.mjs` exercises deferred responses against the actual application function. Browser fixtures use disposable state and fake Pi; the busy-submission test records HTTP delivery metadata while holding a real fixture stream, because fake Pi does not implement upstream busy prompt delivery.

## No Project lifecycle and compact layout

`draft-conversations.mjs` owns versioned browser-only records under `pi-webui-draft-conversations-v1`. `draft:` IDs never enter server tab catalogs, RPC, SSE or restore payloads. The store validates records, rejects oversized writes without truncating memory, and preserves unreadable storage unchanged. Opening No Project selects a client blank; leaving nonempty text saves a draft row in the sidebar's top list. First submission creates a real tab and retires only the captured draft identity, preserving later edits and navigation. Failed dispatch recovers text into that real session. Per-page activation prevents duplicate submissions; durable creation idempotency after a lost response and reload is not provided by the existing endpoint.

`POST /api/tabs` accepts `{workspaceKind:"no-project"}` without a client cwd or session selector. `lib/server/no-project-workspaces.mjs` allocates a private exclusive UUID directory under the resolved agent root's `webui/no-project`, validates its canonical identity, and filters inherited session-selection and initial-input arguments before launch. Tab metadata carries `workspaceKind` and `noProjectId` alongside the physical cwd. Supervisor metadata, private restart handoffs and saved workspaces preserve those fields. Resume retains the original directory. Missing or mismatched owned directories fail validation; closing a tab never deletes its directory.

For No Project tabs, including under OMP, and for normal Pi project tabs, `POST /api/new-session` and exact `/new` share `createFreshConversationTab` in `bin/pi-webui.mjs` and return `data.nextTabId`, the fresh `data.tab`, all `data.tabs`, and `data.sourceTab`. `shouldOpenSeparateNewSessionTab` checks `workspaceKind === "no-project"` first, then falls back to in-place replacement only for project tabs under OMP or for project-tab `POST /api/new-session` requests that pass an explicit `parentSession` in that operation, not based on source ancestry. The outer response tab remains the source request context. Project tabs reuse the source cwd while preserving Git worktree metadata and strip inherited startup session selectors and initial-input arguments, while No Project tabs allocate a fresh private folder. The frontend adopts the new tab via `followFreshConversationResponse` only on the initiating browser and only while that originating context is still current, leaving the source process, session, message cache, draft, pin, and placement intact. Concurrent resets, active work, compaction, workspace switches, and natural-conversation admission remain guarded. These directories isolate working files, not shell permissions.

`shell-inspector-resize.mjs` reports committed widths through the shell callback; the app persists the existing browser-local `inspectorWidth`. Effective viewport clamping does not overwrite the saved value. Cancellation restores the pre-drag width, including Escape after focus moves. `focused-composer-disclosure.mjs` positions the original More tray and Options menu without taking over dispatch or visibility. Tooltip portals keep invisible legacy pseudo-elements from extending the tray. The overview uses natural card height and a two-column layout where needed; constrained windows scroll the whole card host instead of clipping its content.

The compact application hides its duplicate model/effort strip and retains the busy submission selector. Footer controls and options have stable focus keys across footer replacement. The effort picker focuses its selected value before falling back to the first enabled option. Classic and mobile retain their established settings controls.

Verification lives in `no-project-workspaces.test.mjs`, `no-project-http-harness.test.mjs`, `update-tab-restore-harness.test.mjs`, and the No Project, compact-layout, composer-disclosure, More, footer and inspector-resize browser specs. All use disposable state and fake Pi; they do not establish real-provider or Windows filesystem parity.

## Shell ownership

Classic and mobile adapters in `public/app.js` share five flat ES modules:

- `shell-actions.mjs` preserves palette matching and checks captured session/project targets before dispatch. Stable action IDs identify entries across catalog refreshes. The app rebuilds the catalog at execution. Captured session identity rejects same-tab replacements without changing stream ownership; successful New session replies invalidate actions before refreshed state arrives. Compact availability includes both authoritative busy state and locally pending requests. Existing handlers retain asynchronous guards and server authorization remains authoritative.
- `shell-navigation.mjs` owns the browser history listener and writes. Mobile navigation commits history before changing the rendered state, so a failed write leaves the current view intact. Unrelated history fields and URL parameters survive.
- `shell-preferences.mjs` reads the versioned browser preference without repairing unknown records. The pure effectiveShellPreferences resolver selects Focused only for an absent browser record and exact fresh server cohort; corrupt or unavailable storage stays Classic. Phone and tablet mode choices remain independent; `shell=classic` takes precedence. A valid explicit browser choice always wins, including when cohort metadata arrives after that choice. Pins use bounded printable catalog IDs; inspector navigation keeps its stricter ID grammar.
- `shell-view-host.mjs` moves canonical DOM nodes and restores their original homes, focus, selection and scroll. The app retains section visibility and disclosure attributes. Moving or restoring a view never owns its session, runner or stream lifetime.
- `shell-surfaces.mjs` owns one drawer keyboard listener and restores prior attributes. Native modal dialogs retain keyboard ownership. Replacing a drawer invalidates pending focus returns without closing feature resources.

The modules ship with the package and participate in the service-worker cache. Keep module imports, cache versions, browser entry URLs and pinned asset tests coherent. Node contracts cover action targets, preferences and history. `tests/browser/shell-ownership.spec.mjs` exercises real DOM ownership; `mobile-foundation.spec.mjs` checks app integration. These checks do not replace the overhaul plan's later parity and platform gates.

## Compact desktop integration

Project and Activity are inspector destination tabs. `shell-workspace.mjs` keeps their section selector in the inspector header and exposes a conversation-local Overview slot. `conversation-overview.mjs` renders keyed rows and positions the editor popover. `app.js` validates the draft or session and folder before dispatching actions to the workspace, footer, Changes and Guided Git controls. Drafts share the footer’s Git panel snapshot. Sessions refresh their panel when the target or Git summary changes. Usage windows come from the selected provider’s Activity snapshot or matching footer headers. Home and Settings temporarily hide the card without changing the browser’s `overviewOpen` preference.

`activity-usage-controller.mjs` computes pace for both Overview and Activity. The marker tracks elapsed time because both views show quota used. Clamp the elapsed share to 0–100% and compare usage against the unrounded value before rounding the marker position. Relative resets use the snapshot’s fetch or capture time so the existing 30-second render ticks advance the marker without another request. The shared tooltip reads the current values from `usagePaceForMeter` so it can show the comparison without parsing the accessible text. `tests/conversation-overview-adapter.test.mjs` covers the calculation and `tests/browser/activity-usage-controller.spec.mjs` checks marker movement and removal on reused bars.

`tests/browser/overview-workspace.spec.mjs` exercises both states with a disposable repository and simulated usage responses. `tests/browser/overview-editor-tooltips.spec.mjs` checks that opening the editor menu preserves the card and Work row positions. After a regular push, the server checks the chosen remote’s local symbolic HEAD to identify custom default branches. The existing PR review flow handles a separate Create PR action.

The split frame uses the mounted parent workspace to select Compact, even at phone and tablet widths. The parent owns session navigation and the split close action. The child mounts the same conversation shell with navigation collapsed and keeps its Overview choice in memory. The split test in `tests/browser/ui-polish-session-actions.spec.mjs` checks separate drafts, the Git footer and pane controls across a resize. `tests/browser/overhaul-w7-responsive.spec.mjs` covers Classic split recovery.

The localhost-only `GET /api/files/workspace-editors` returns IDs and labels. `POST /api/files/open-workspace` requires an explicit tab or draft, an editor ID and the expected folder. The server validates the resolved workspace, looks up the fixed command again on absolute PATH entries and passes the folder as one argument without a shell. Success means the process started. `tests/workspace-editors.test.mjs` uses stand-ins and `tests/browser/overview-editor-tooltips.spec.mjs` intercepts launches to avoid opening desktop apps.

The shared tooltip handler prefers styled text and falls back to native titles or button labels. It suppresses inherited browser titles along the hovered path and restores them on exit. The browser tests cover dynamic updates, nested titles, focus and Escape.

`themed-selects.css` uses native customizable-select support behind a CSS feature query. Options, disabled states, optgroups and change events remain browser-owned. Unsupported engines retain a themed native control. Shared styled tooltips use a manual popover when supported so clipped containers and native dialogs cannot cover them; the existing fixed portal remains the fallback. The scoped model picker records whether its opener was the footer or composer and resolves the current button after footer rerenders.

`focused-shell-adapter.mjs` places canonical views in `shell-workspace.mjs` and restores them with the shared view host. It moves the existing model/effort rows, footer administration controls and Abort/End buttons; feature controllers retain request targets and resource lifetimes independently of view placement. The original Control Deck visibility and order are retained for Classic. Desktop preview preferences never write the durable layout schema.

`shell-tools-launcher.mjs` renders caller-supplied action records, categories and pins in a native dialog. The app rebuilds the catalog and rechecks captured session/project targets before execution. Native modal ownership remains with the browser. History writes precede view changes and preserve unrelated state and URL identity.

`tests/browser/focused-shell-integration.spec.mjs` uses the shared disposable `session-fixture.mjs` to exercise actual drafts, controls, history, rollback, responsive mode transitions and Abort inside the launcher. Worker component fixtures cover layout and keyboard contracts; they do not establish whole-app parity. New files ship as flat assets and participate in the PWA cache.

### Session shelves

For persistent Pi sessions, pins, pin order, placement (`top` or `settled`), and active workspace membership are server-authoritative via `GET`/`PUT /api/session-organization` (see [Shared sidebar organization, workspaces, and fast loading](#shared-sidebar-organization-workspaces-and-fast-loading)). `session-shelf-state.mjs` (`pi-webui-session-shelves-v1`) and `session-organization.mjs` (`pi-webui-session-organization-v1`) remain the browser-local fallback for OMP, `--no-session`, and older servers without the organization capability; section expansion (`working`/`settled`) stays browser-local in all modes. The v1 record keeps its `inbox` key and stored expansion boolean for rollback compatibility while the unlabeled top list ignores that collapse value. Complete metadata snapshots may prune closed IDs; rendering alone never prunes missing IDs. Reconciliation also runs outside the mounted sidebar.

`session-shelves.mjs` owns stable headers and body slots. The app owns the rows and renders shelf-qualified group fragments while preserving canonical custom group IDs. Live Settle and Unsettle callbacks revalidate session lifetime and identity. Group close uses only the fragment's tab IDs. Compact desktop rows and phone rows replace the × and ellipsis buttons with a context menu opened by right-click, long press, the Menu key, or `Shift+F10`; opening it never selects or launches the target. Both phone layouts (`usesPhoneSessionShelves`, `populateSessionShelves`, and `mobileRenderSessions`) render the shared session shelves and touch actions alongside the separate 200-row Resume picker. Classic desktop and top tabs keep ×.

The first complete `GET /api/tabs` response for a new `historyBoot` seeds idle, persisted, or retained tabs when running in browser-local fallback mode; with server organization enabled, shared snapshots and `excludedSavedIdentities` project directly without writing from render. The sidebar requests `GET /api/tabs/history`, which returns `{ sessions, complete, historyBoot, historyVersion, canDelete }` and never exposes `hiddenPaths`. Saved rows held as unsettled only by inactive workspaces are excluded before unknown-row defaults, while staying available in the full Resume picker. Explicit **Unsettle** on a closed saved row sends `PUT /api/session-organization` without calling `POST /api/tabs/history` or launching Pi; it focuses the moved row on the initiating device without changing active selection.

Both `POST /api/tabs/history` and `POST /api/switch-session` route through one verified Resume operation (`sessionHistory.resumeSaved`) under the canonical path reservation. It checks catalog membership, regular-file confinement, and the current file header ID, validates any live or pending owner (including positive RPC session IDs and post-spawn rechecks), rejects path-swap identity mismatches with `409`, and decides whether to reuse or launch. A title click requests `includeSnapshot: true` and uses `deferPrime: true`. Only a verified fresh launch can attach `initialSnapshot` (up to `MAX_SNAPSHOT_BYTES = 64 MiB` on disk, projected up to `24 MiB`, with a SHA-256 `digest` reconciled via `GET /api/messages?snapshotDigest=...`); reuses, races, identity mismatches, unstable reads, and oversized files return no snapshot and load live.

With a provisional snapshot, the server starts Pi and shares the pending startup state request with the first state refresh. The browser uses the ordinary tab cache for immediate display and replaces or confirms it once live messages arrive. Matching message counts and a matching last message cannot establish that earlier messages are unchanged.

Run `node tests/benchmark-settled-cold-open.mjs` with Chromium installed to measure three cold selections and three warm switches per scenario. The benchmark uses disposable Pi profiles and synthetic conversations. It measures the first and last transcript markers with an enabled composer, two animation frames later, the first successful state response, and completion of the live message refresh separately. The delayed scenario adds two seconds before the saved session’s Pi process loads. Run `node --test tests/settled-cold-open.test.mjs` for the real Pi comparison, crash handling, and early prompt submission.

The history scanner (`lib/server/session-history-scanner.mjs`) handles the flat directory selected with `--session-dir` and the default per-project layout. `listCatalog()` returns `{ sessions, complete, hiddenPaths }` while `list()` preserves the array API. It confines canonical paths to the configured root, deduplicates aliases before reading, and rechecks the handle and path after reading. Up to 16 readers (`SCAN_CONCURRENCY = 16`, with discovery concurrency 64 / dir concurrency 32 / folder check concurrency 64) reuse 512 KiB buffers, skip unambiguous Pi tool results, and parse other records one line at a time.

Each history instance caches up to 16,384 metadata entries (`HISTORY_CACHE_VERSION = 1`). A scan checks the five-field bigint stat tuple (`dev`, `ino`, `size`, `mtimeNs`, `ctimeNs`) before reusing an entry. Files changed in the last 25 ms (`RACY_STAT_WINDOW_NS`) bypass the cache to catch same-size rewrites on coarse clocks. Malformed cache rows are rejected individually without losing adjacent valid entries. Incomplete scans never clear or prune unseen cache entries or retire sidebar choices. The scanner checks each distinct working folder once per scan (hiding missing or non-directory folders without deleting sessions or their choices) and exposes `validateSavedSessionTarget` for bounded cold validation using the same discovery rules.

The supervisor keeps unresolved blocking requests in memory separately from the replay ring. Authenticated attach sends these requests in one private frame before the tab snapshot, with room for a maximum-size Pi record. Overflow flags a replay gap and preserves any available replay evidence. The attached snapshot replaces replayed pending state before live events drain. A flushed one-way answer, expiry or child exit clears the request. Older supervisors fall back to event replay.

Run `node --test tests/session-history.test.mjs tests/session-history-catalog-and-validation.test.mjs tests/durable-rpc-supervisor-harness.test.mjs` and the Chromium `persistent-threads.spec.mjs` fixture for recovery, identity, confinement, cache invalidation and empty startup.

Run `node tests/benchmark-session-history.mjs` to compare cold and warm scans with Pi's session list, or `node tests/benchmark-sidebar-scan.mjs` for the isolated cold/warm/fresh-process sidebar scan benchmark described below. To measure the history request and the first frame with a saved row, run `PI_WEBUI_HISTORY_BENCH=1 node_modules/.bin/playwright test 'browser/persistent-threads.spec.mjs' -g 'beyond' --workers=1 --repeat-each=3`. Each repetition starts a fresh server and loads 251 sessions five times with 125 MiB of synthetic tool output.

Run `node --test tests/session-shelf-state.test.mjs` and the Chromium `session-shelves.spec.mjs` and `session-shelves-integration.spec.mjs` scenarios for storage, activity wake, keyboard focus, draft continuity, grouped membership and layout fallback. All actual-app fixtures use fake Pi and isolated settings.

### Sidebar session actions

The sidebar owns presentation, local drafts, and browser-only view state. The server owns shared sidebar organization (for persistent Pi sessions), session identity, launch, stop, file mutation, and catalog consistency. The title suggestion path returns text only and never mutates anything.

**Organization persistence.** For persistent Pi sessions, the server persists pins, pin order, placement, explicit clears, workspaces, and `automatic_draft` in `<agentDir>/webui/sidebar-organization-<catalogId>.v1.json`. Browser storage keeps scoped drafts in `pi-webui-workspace-drafts-v1` (schema v2, reads v1) and `pi-webui-draft-conversations-v1`, per-catalog import progress in `pi-webui-session-organization-import-v1`, and untouched legacy rollback records in `pi-webui-session-organization-v1` and `pi-webui-session-shelves-v1` (which also serve OMP, `--no-session`, and older servers). Saved choices follow `(canonicalPath, sessionId)` across tab replacement, first save, and server restart; unsaved live tabs use a server-issued transient token persisted as `conversationKey` in supervised metadata. Completion serials apply within a boot and durable timestamps compare across restarts. Catalog omissions never prove deletion; only confirmed deletion retires an identity across workspaces.

**Identity and invalidation.** `GET /api/tabs` and `GET /api/tabs/history` carry `historyVersion` and `historyBoot`; `GET /api/tabs` and `webui_connected` also carry `organization` and `automaticDraft` when supported. Live streams deliver `webui_session_history_changed`, `webui_session_organization_changed`, `webui_workspace_saved`, `webui_workspace_loaded`, and `webui_tab_closing` (with `reason`). Organization edits never bump `historyVersion` or trigger a history scan. When no active stream is available (such as a selected draft, zero tabs, or an idle tab with a broken stream), `createHistoryVersionWatcher` and the attention scheduler piggyback catch-up on `GET /api/tabs` (15-second base interval, capped backoff up to two minutes), reloading history or organization only when the relevant revision or boot advances.

Live tab metadata includes `sessionId` when known, `organizationTarget` (when supported), and an opaque `actionToken` bound to boot, tab, conversation, and activity. The history response exposes `data.canDelete` and `data.complete`. Each entry reports whether the scanner found user text in `hasMessages` and carries a `revision` derived from `dev`, `ino`, `size`, `mtimeNs`, and `ctimeNs`.

**Routes.** All three session-file routes are registered in `lib/server/route-policy.mjs` with explicit local access, bounded JSON bodies and request admission, and enforce the existing Host, origin and fetch-metadata checks. Remote requests are denied.

| Route | Request | Response `data` |
| --- | --- | --- |
| `POST /api/tabs/history/delete` | `confirmed: true`, `sessionPath`, `sessionId`, `revision`; for a live delete also `tabId` and `actionToken`; or `metadataRetryId` to retry metadata retirement only | `method` (`trash` or `unlink`), `sessionPath`, `closedIds`, `tabs`, `organization` |
| `POST /api/tabs/history/rename` | `name` plus either `tabId` and `actionToken`, or `sessionPath`, `sessionId` and `revision` | `name`; the catalog is refreshed |
| `POST /api/tabs/history/suggest-title` | the same target without `name`, or an explicitly requested `draftText` | `title` |

`POST /api/tabs/close` accepts optional `actionTokens` keyed by tab ID, `reason` (`close`, `classic_close`, `group_close`), and `metadataRetryId` for retrying failed post-stop metadata persistence without stopping again. Each `closedSessions` record contains an `id` and a nullable `sessionPath`. A partial group close returns the successful IDs and a `failed` array of `{ id, message }`. When stop or deletion succeeds but sidebar metadata persistence fails, the response includes `organizationMetadataPartial: true` and `organizationMetadataError: { code, message, retryable, retryId }`. A failed delete reports its `code`, `closedIds`, `closedSessions`, and current `tabs` at the top level. A draft title stays local until the draft becomes a live thread.

For disposable deletion tests, set `PI_WEBUI_TRASH_COMMAND` on the test server to a JSON array containing the executable followed by its arguments. The server appends the session path. Use a helper that moves files into the fixture's private directory. An absent or invalid override selects the default `trash` command. See `tests/session-history-actions-http.test.mjs` and `tests/session-action-races-http.test.mjs`.

**Delete safeguards.** Delete accepts only a regular JSONL file under the canonical session root, including linked profile roots; file symlinks and reserved filenames are rejected. The server checks catalog membership, the open file's header ID and working folder, then compares the open handle and a fresh path stat with the confirmed revision and returns 409 on any change. A history-only request requires no live owner. A live request binds the confirmed tab, conversation and current activity; a new owner, new work or ambiguous ownership is rejected before stopping, and identity and revision are rechecked after stop. A stale history request is never upgraded to a live delete. Stop must be confirmed, including a transport failure returned without throwing. A failed stop keeps the tab and file and reports partial effects. Uncertain shutdown writes keep the file. A canonical-path reservation covers both delete routes, offline rename, close, history open, Resume, Undo, startup restore and saved-workspace load, and is released on every exit. It coordinates one server only.

Deletion tries the system trash asynchronously with a bounded timeout and cleanup. Permanent `unlink` is used only when no trash helper is available, after fresh validation. A nonzero exit, timeout, disappearance or ambiguous failure stops without a second destructive attempt. Success removes matching Undo descriptors, invalidates the catalog and scan cache, rejects scans started before the mutation and orders corrected cache writes after older ones. The browser removes only the target, moves focus to the next row, the previous row or the Settled toggle, and retries only the read when removal succeeded but refresh failed. Workspace directories, including No Project, are kept.

### Session title suggestion service

`lib/server/session-title-suggestion.mjs` exports `suggestSessionTitle({ messages, draftText, signal })`, which resolves to a title string of at most 44 characters. The route validates the target first and passes exactly one source: the active-branch messages or session entries of that conversation, or `draftText` when the user explicitly requested a suggestion for a draft. Passing both, neither, or a non-array `messages` is rejected before settings are read. The route aborts `signal` when the client disconnects.

`buildTitleExcerpt` reads only `role: "user"` text parts. It strips the `Attached files:` list and the default attachment-only message that `public/app.js` appends, `<assistant_citations>` blocks and `[assistant-quote-N]` tokens from `public/assistant-citations.mjs`, expanded `<skill>` blocks and `<file>` contents. It then keeps up to six of the earliest messages, 400 characters each and 1,200 characters in total; a draft is capped at 1,200 characters. Assistant, tool-result, custom, compaction and branch-summary messages and images are never read.

The service reads the existing session-summary preferences and requires `configured`. It ignores `enabled`, because the user explicitly asked. It resolves `model.provider` and `model.modelId` through a fresh SDK `ModelRuntime` over the current Pi profile without network catalog refresh, then calls `completeSimple` with the configured reasoning level when the model supports it, `maxRetries: 0`, `cacheRetention: "none"` and a 2,048-token limit. Caller abort and a 30-second timeout cover settings, runtime setup and the model call, and the promise settles even if a dependency ignores the signal. Nothing is persisted or logged.

Failures throw `SessionTitleSuggestionError` with a stable `code` and a suggested HTTP `status`: `invalid_request` (400), `no_user_text` (422), `not_configured` (409), `config_unreadable`, `model_unavailable` (503), `aborted` (499), `timeout` (504), `upstream_failed` and `empty_title` (502). Messages are fixed strings. Prompts, excerpts, file paths and upstream error text never appear in them. `createSessionTitleSuggester({ readPreferences, getModelRuntime, timeoutMs })` builds the same function with injected dependencies, for example to reuse the server's cached auth runtime.

Run `node --test tests/session-title-suggestion.test.mjs`. It uses stub runtimes for content boundaries, missing configuration, disabled automatic summaries, upstream errors and aborts, caller cancellation and timeouts. It also drives the installed SDK `ModelRuntime` against a local stub HTTP endpoint with a temporary `models.json`, so it checks the actual request payload without live tabs, user settings or a real provider.

### Shared sidebar organization, workspaces, and fast loading

#### Route access and HTTP/SSE contracts

`lib/server/route-policy.mjs` registers `GET /api/session-organization` and `PUT /api/session-organization` as `group: "tabs"`, `tab: "none"`, `ompUnsupported: true`. Both routes follow the existing authorized interface-preference access rules (localhost and authenticated remote clients), enforce the shared trust gate, return `Cache-Control: private, no-store`, return `503 STARTUP_INCOMPLETE` before `startupProbeReady`, and return `501 ORGANIZATION_UNSUPPORTED` when running under OMP or `--no-session`. Localhost-only session deletion, rename, and title suggestion routes keep their existing localhost restrictions.

| Route | Contract |
| --- | --- |
| `GET /api/tabs` | Returns `503` until `startupProbeReady` or during an active workspace switch (`readConsistentTabsSnapshot`). When supported, adds `organization` (`boot`, `catalogId`, `workspaceId`, `initialWorkspaceId`, `activationGeneration`, `revision`, `status`, `readOnly`, `errorCode`, `sourceNamedWorkspaceId`, `sourceNamedRevisionId`, `loadedRevisionId`, `loadedOriginActivationGeneration`), `automaticDraft`, `workspaceLayout` (`groups`, `idMap`, `activeTabId`, `activationGeneration`, `workspaceId`), and per-tab `organizationTarget` (`{ kind: "saved", path, sessionId }`, `{ kind: "transient", token, boot, tabId, createdAt, generation }`, or `null`). Omitted for OMP and `--no-session`. |
| `GET /api/session-organization` | Handled by `lib/server/sidebar-organization-http.mjs`. Supports full snapshots and conditional reads (`sinceRevision`, `boot`, `catalogId`, `workspaceId`, `activationGeneration`). Positively verifies every saved identity before publishing (fast path against a complete fresh catalog; bounded cold validation up to `MAX_GET_BOUNDED_VALIDATIONS = 64` at concurrency 8, or one coalesced `listCatalog()` read above 64). Returns visible `records` and `excludedSavedIdentities` (held unsettled only by inactive workspaces). Never exposes `hiddenPaths`. |
| `PUT /api/session-organization` | Requires `{ boot, catalogId, workspaceId, activationGeneration }` plus exactly one of `actions` (`[{ action: "pin"\|"unpin"\|"settle"\|"unsettle", target, expectedRevision }]`) or initial-workspace-only fill `items` (`[{ target, place?, pinned?, mark? }]`). Limits: `MAX_BATCH_ACTIONS = 100`, `MAX_BATCH_BYTES = 256 KiB`. Rejects duplicate targets and forbidden private draft/transcript fields (`DRAFT_DATA_FORBIDDEN`). Validates targets and live activity at commit under lock. Returns `200` on full or partial commit (`context`, `revision`, `committed`, `partial`, `results`) and `409` when all items conflict or context drifts (`STALE_BOOT`, `STALE_CATALOG`, `STALE_WORKSPACE`, `STALE_ACTIVATION`, `MIGRATION_NON_INITIAL_WORKSPACE`). |
| `GET /api/workspaces`, `POST /api/workspaces`, `POST /api/workspaces/:id/load`, `DELETE /api/workspaces/:id` | Handled by `lib/server/sidebar-workspace.mjs` with `Cache-Control: private, no-store`. `GET` returns `workspaces` plus separate `automaticDraft` (`slotId: "automatic_draft"`, `originWorkspaceId`, `originActivationGeneration`, `revisionId`, `name`, `savedAt`, `tabCount`, `savedUnsettledCount`, `pinCount`). New save/load requests send context, `groups`, `activeTabId`, and boolean `hasLocalDraftsHint`/`localDraftsDirty` (never draft text or refs); loads send `replaceOpenTabs: true`, `autoSaveCurrent: true`, `confirmedTabs: [{ id, actionToken }]`, and optional `targetRevisionId` (or load `automatic_draft`), while keeping legacy `saveCurrent`/`discardCurrent` compatibility for older clients. |
| `POST /api/tabs/reopen` | Validates closed identity, visibility, activation, and post-close revision before launch; returns `201` with `{ tab, tabs, organization, organizationRecord }` (plus optional `organizationMetadataPartial`) or `409` (`UNDO_SUPERSEDED`, `IDENTITY_MISMATCH`, `STALE_ACTIVATION`) without launching. |
| `POST /api/new-session` and `/new` | Shares `createFreshConversationTab` via `shouldOpenSeparateNewSessionTab` for all No Project tabs (including OMP) and normal Pi project tabs, returning `data.nextTabId`, `tab`, `tabs`, and `sourceTab`. Preserves in-place replacement for project tabs under OMP and project-tab requests that explicitly pass `parentSession` in that operation. |

**Server events.** `webui_connected` includes `organization`, `automaticDraft`, `historyBoot`, and `historyVersion` so the first TCP chunk covers the browser's 3-second foreground-refresh suppression window. `webui_session_organization_changed` broadcasts `{ boot, catalogId, workspaceId, activationGeneration, revision }` after commit without triggering history scans, adding optional `reason: "activity_wake"` when server activity wakes a settled thread so clients schedule a bounded, coalesced tab reconcile via `attentionScheduler` without polling tabs for ordinary edits. Workspace events remain distinct from organization revision events: scoped `webui_workspace_saved` carries `{ workspaceId, workspaceName, revisionId, tabCount, evictedIds, workspaces, automaticDraft, organization }`, whereas scoped `webui_workspace_loaded` carries `{ workspaceId, workspaceName, targetWorkspaceId, tabCount, warningCount, closedIds, idMap, groups, activeTabId, warnings, partial, tabs, organization, loadedRevisionId, loadedOriginActivationGeneration, savedAutomaticDraft, automaticDraft, workspaces }` plus optional `outgoingPromotions` and `savedCurrentId`. `webui_tab_closing` includes `reason`, such as `"workspace_switch"`.

#### Store, identity, workspaces, and recovery

- **Private atomic persistence (`lib/server/private-json-store.mjs`).** `enqueueFileMutation` serializes same-process writes per resolved path. `withPrivateFileLock` manages per-writer JSON lock records under `<file>.lock` (`DEFAULT_LOCK_TIMEOUT_MS = 2_000`, `DEFAULT_LOCK_INVALID_RECORD_GRACE_MS = 1_000`, dead-PID cleanup, retry on concurrent directory removal, and Windows retry attempts). `writeAtomicJson` flushes a unique temp file (`0o600`) before atomic replacement, and `readStrictJsonFile` rejects corrupt or truncated files without overwriting them.
- **Scoped sidebar store (`lib/server/sidebar-identity.mjs`, `lib/server/sidebar-organization-store.mjs`).** `SIDEBAR_STORE_VERSION = 1` lives at `<agentDir>/webui/sidebar-organization-<catalogId>.v1.json` and opens only after `initializeWebuiShellRollout` finishes prior-use checks. `computeCatalogId` hashes canonical `sessionRoot`, flat/custom mode, `agent`, and `profileDir` into `cat1.<24-char-base64url>`. Store bounds are `MAX_STORE_RECORDS = 20_000` and `MAX_STORE_BYTES = 8 MiB`. Corrupt, unreadable, or newer-version files remain untouched and put the store in degraded read-only mode (`status: "degraded"`, `readOnly: true`, safe `errorCode`), permitting ordinary tab work while refusing organization edits, legacy imports, and workspace mutations.
- **Live identity and promotion (`lib/server/sidebar-live-identity.mjs`).** Saved identities require canonical `(path, sessionId)`. Unsaved live tabs receive a server-issued transient identity (`token`, `boot`, `tabId`, `createdAt`, `generation`) stored as `conversationKey` in `supervisedTabMetadata`, because keys containing `token` are stripped. First verified save promotes state and revision atomically with bounded in-memory retries (`TARGET_BUSY` on contention). Retained supervisor tabs rebind on `SIGTERM` or restart only with verified continuity; unmatched transient records drop after authoritative restoration.
- **Workspaces and switch recovery (`lib/server/sidebar-workspace.mjs`, `lib/server/sidebar-workspace-snapshots.mjs`, `lib/webui-workspaces.mjs`).** Supports up to `WEBUI_WORKSPACE_LIMIT = 20` named workspaces plus one `automatic_draft` slot. Named v1-compatible snapshots of 1–30 open tabs (`WEBUI_WORKSPACE_TAB_LIMIT = 30`, evaluated by `buildV1Projection` on `openMembers` alone so saved-only unsettled rows do not count toward the v1 tab cap) remain mirrored to `<XDG_CONFIG_HOME or ~/.config>/pi-webui/workspaces.json` or `PI_WEBUI_WORKSPACES_FILE`, bound to exact scoped revisions by digest; zero-open-tab and >30-open-tab workspaces, pins, saved-only unsettled rows, and `automatic_draft` live only in the scoped sidebar store. `explicitClears` (`placeCleared`, `pinCleared`) are stored separately from membership so Settled history stays shared and is never copied into workspaces. Unpinned Settled terminals are excluded from snapshots. `isWorkspaceSwitchInProgress` blocks competing writes (`409`) and partial reads (`503`). One switch coordinator stages destination and outgoing recovery data durably before stopping tabs, commits active pointer and `automatic_draft` atomically, and runs the same recovery reconciliation on transient I/O errors, lost commit responses, or restarts without repeating confirmed stops or launches. Restoring a saved member checks canonical path and verified `sessionId` inside the path reservation and skips mismatched replacements with a warning.

#### Lifecycle and shutdown

`lib/server/sidebar-lifecycle.mjs` centralizes explicit Close (`close`, `classic_close`, `group_close`, `direct_delete`, `delete_stop_fallback`), non-settling Close (`workspace_switch`, `shutdown`), Delete retirement, server Undo (`reopenClosedTab`), and shutdown flushing (`DEFAULT_SHUTDOWN_HARD_DEADLINE_MS = 4_000`).

- Work, pending input, completion marks (boot-scoped serials plus durable timestamps), and Settle serialize inside the store lock; `applyActions` and `applyMigrationBatch` run a synchronous `verifyLiveTarget` check after async verification so work starting mid-batch cannot be settled.
- Undo validates identity, visibility, active workspace/activation, and post-close revision before launching (`createTab` supports `beforeLaunch` prepare/spawn guards) and coordinates concurrent matching sidebar, picker, and Undo opens under the path reservation without losing single-process ownership.
- If a confirmed stop or file deletion fails to persist sidebar metadata, the server stores a bounded retry ticket (`MAX_PENDING_METADATA_RETRIES = 256`) and returns `organizationMetadataPartial: true` with `organizationMetadataError.retryId`. Retrying via `metadataRetryId` retries only metadata persistence and returns `409 REVISION_CONFLICT` (`retryable: false`) if superseded.
- Shutdown stops accepting new launches/writes, captures RPC identity while available, drains accepted edits, checks exit-flushed session files against captured identity after child exit, and flushes promotions and history cache writes within the bounded hard deadline.

#### Scanner, startup warmup, and browser synchronization

- **Warmup and parallel package probes.** `createSessionHistory` (`lib/server/session-history.mjs`) coalesces concurrent scans per `mutationGeneration` (`MAX_SCAN_ATTEMPTS = 3`), orders cache writes through `diskSaveChain`, invalidates before `bumpHistoryVersion` even for empty path lists, and exposes `warm()` with a single-use 5-second TTL (`WARM_RESULT_TTL_MS = 5_000`) started alongside `prewarmCriticalStaticAssets()`. `verifySessionHistoryDiscoveryStamp` rechecks directory freshness and generation at the final warm handoff. `lib/server/optional-package-roots.mjs` runs `npm root -g` and direct `bun pm bin -g` probes in parallel without a separate `bun --version` call, keeping Bun's default global root when the executable exists but fails, and returning `[]` when absent.
- **Browser context policy and selection (`public/sidebar-context-policy.mjs`, `public/session-organization-sync.mjs`, `public/app.js`).** All ingress paths (tab snapshots, SSE greetings and events, health probes, workspace mutations, and native Resume replies) evaluate `evaluateSidebarContextTransition`, `evaluateBootObservation`, and `isStaleHealthProbeResult` before applying side effects. `initializeTabs()` stays zero-argument, consumes the startup promise once, and preserves one-time `?tab=`, `reloadView`, and stored selection across initial failures until the first authoritative tab apply (`initialTabsSelectionConsumed`), preventing replay on follow-up boot hops or retries. Composer ownership unlocks only after view readiness (`startupViewReady` and `initialTabsLoadSucceeded` with an active thread or draft), keeping Retry available if startup fails before the view is ready. `createSessionOrganizationSync` queues per-thread mutations optimistically, cancels dependent queued writes on conflict to show current state plus explicit Retry, and refreshes authoritatively on stream open, visibility change, and drift. `prefetchInactiveTabCommandCatalogs()` waits until `criticalStartupRefreshComplete`, drains immediately when ready, and caps inactive command requests at `MAX_INACTIVE_COMMAND_CATALOG_CONCURRENCY = 2`.
- **Browser-local workspace drafts (`public/workspace-draft-store.mjs`, `public/draft-conversations.mjs`).** Persists standalone drafts, draft titles and pins, and desktop and mobile composer drafts per `(catalogId, workspaceId, revision/workingCopy)` in `pi-webui-workspace-drafts-v1` (schema v2, reads v1, deduplicates unchanged versions across switches, and bounds catalogs, workspaces, revisions, recoveries, and tombstones). Captures immutable send-submission references before clearing UI (`markConversationComposerSent`, `markClientDraftDisposed`) so concurrent edits in another pane survive delayed acknowledgments, remaps exit-flushed promoted tabs via `outgoingPromotions` and `tab.organizationPromotedFromToken`, and enforces `assertNoDraftFields` and forbidden wire keys so private text and refs never enter shared sidebar or workspace payloads.
- **Legacy migration (`public/session-organization-migration.mjs`).** Reads `pi-webui-session-organization-v1` and `pi-webui-session-shelves-v1` read-only, tracks per-browser and per-catalog progress in `pi-webui-session-organization-import-v1`, verifies matches against visible rows, merges pin-only entries with underlying shelf settlement marks, sorts pins oldest-first across sequential fill-only batches (up to 100 items / 256 KiB) targeting only the initial workspace, advances only on acknowledged items, defers unavailable hidden rows without retry loops, and leaves legacy records intact for rollback.
- **Service worker (`public/service-worker.js`).** Precaches `sidebar-context-policy.mjs`, `session-organization-sync.mjs`, `session-organization-migration.mjs`, and `workspace-draft-store.mjs` in `APP_SHELL`.

#### Tests and benchmark methodology

Focused Node suites:

- Storage, identity, and HTTP: `tests/sidebar-private-json-store.test.mjs`, `tests/sidebar-organization-store.test.mjs`, `tests/sidebar-workspace-store.test.mjs`, `tests/sidebar-live-identity-and-http.test.mjs`, `tests/sidebar-organization-http-harness.test.mjs`, `tests/sidebar-workspace-http.test.mjs`, `tests/sidebar-lifecycle.test.mjs`, `tests/sidebar-switch-recovery.test.mjs`, `tests/sidebar-persistence-regressions.test.mjs`, `tests/sidebar-resume-identity.test.mjs`, `tests/sidebar-new-session.test.mjs`.
- History, startup, and routes: `tests/session-history.test.mjs`, `tests/session-history-catalog-and-validation.test.mjs`, `tests/webui-boot-history-wiring.test.mjs`, `tests/optional-package-roots.test.mjs`, `tests/route-policy.test.mjs`, `tests/session-history-version.test.mjs`, `tests/settled-cold-open.test.mjs`.
- Browser domain, drafts, migration, and recovery: `tests/session-organization.test.mjs`, `tests/session-organization-migration.test.mjs`, `tests/session-organization-sync.test.mjs`, `tests/sidebar-context-acceptance.test.mjs`, `tests/sidebar-shared-actions.test.mjs`, `tests/sidebar-reconnect-startup.test.mjs`, `tests/workspace-draft-store.test.mjs`, `tests/workspace-draft-retention.test.mjs`, `tests/workspace-confirmation-recovery.test.mjs`, `tests/draft-conversations.test.mjs`, `tests/session-close-undo.test.mjs`, `tests/session-send-lifetime.test.mjs`, `tests/session-summary-lifetime.test.mjs`, `tests/service-worker-lifecycle.test.mjs`.
- Benchmark assertion unit checks: `tests/sidebar-performance-assertions.test.mjs`.

Focused Playwright specs (disposable server, fake Pi, isolated profiles): `tests/browser/sidebar-sync.spec.mjs`, `tests/browser/sidebar-phone-sync.spec.mjs`, `tests/browser/sidebar-workspaces.spec.mjs`, `tests/browser/sidebar-send-ownership.spec.mjs`, `tests/browser/sidebar-startup-input-ownership.spec.mjs`, `tests/browser/persistent-threads.spec.mjs`, `tests/browser/session-history-actions.spec.mjs`, `tests/browser/session-ownership.spec.mjs`, `tests/browser/session-shelves-integration.spec.mjs`, `tests/browser/session-summary.spec.mjs`.

Opt-in benchmarks (do not run in default CI; compare baseline and candidate under identical host conditions and report medians and ranges rather than single trials):

```bash
# Scanner benchmark: synthetic 2,000-file catalog (cold, same-process warm, fresh-process warm)
node tests/benchmark-sidebar-scan.mjs --count 2000 --projects 20 --reps 3
# Optional flags: --flat, --profile-root <read-only-sessions-dir> (isolated cache, no paths/text printed),
#                 --assert-targets (fails if fresh-process warm median >= 30 ms or warm rescans > 0)

# Browser benchmark: desktop + authenticated phone /remote on 2,000 saved conversations
PI_WEBUI_SIDEBAR_PERF=1 npx playwright test tests/browser/sidebar-performance.spec.mjs --workers=1 --trace=off
# Optional env vars: PI_WEBUI_SIDEBAR_PERF_COUNT (default 2000),
#                    PI_WEBUI_SIDEBAR_PERF_REPS (default 3),
#                    PI_WEBUI_SIDEBAR_PERF_PRIMING_DELAY_MS (default 1500)
```

`tests/benchmark-sidebar-scan.mjs` waits 60 ms after writing fixture files (past the 25 ms `RACY_STAT_WINDOW_NS`) and runs each fresh-process warm check in a child process (`--worker-warm-once`) with a 60-second timeout. `tests/browser/sidebar-performance.spec.mjs` (`sidebar-performance-fixture.mjs`) runs a disposable `127.0.0.1` server with fake Pi, separate desktop (`127.0.0.1`) and phone (`localhost`, 390×844 touch, real `/remote-auth` PIN cookie) contexts, and measures cold and warm server readiness, initial and reconnect time to usable saved rows, provisional transcript paint versus delayed priming, and local move latency under held writes. Keep remote-auth navigation and redirect completion outside timed intervals. The loopback fixture has a clear boundary: because it binds `127.0.0.1`, it tests independent origins, mobile viewports, and PIN cookie issuance, but it does not exercise non-loopback challenge gating, remote `canDelete: false`, localhost-only route rejection, or real LAN/Wi-Fi latency.

## Settings ownership

Compact keeps the current workspace mounted beneath a native Settings dialog. `shell-workspace.mjs` moves the run controls into its header. The app keeps the underlying view separate from the Settings history entry so dismissal restores the previous inspector. `tests/browser/settings-entrypoint.spec.mjs` covers backdrop clicks, drag selection, Escape during search and draft preservation.

`settings-workspace.mjs` places the original settings groups in categorized pages through `shell-view-host.mjs`. `settings-navigation-controller.mjs` owns only search, result presentation and keyboard navigation. The app remains the sole history writer and action dispatcher. Settings URLs use the existing `view=settings` and `inspector=settings:<category>` fields plus an optional stable `setting` anchor; invalid entries are dropped and unknown categories recover to Appearance without applying preferences. Existing Theme focus opens its searchable picker. Classic restores original groups and disclosure state.

`settings-resource-controller.mjs` owns tools/skills resources, scope and exact provider/model selection. The app supplies existing HTTP calls and captured tab, session lifetime and native-dialog generation guards. Reads and writes retain their original scope; detached controls and late completions cannot target a replacement. Empty enabled lists and inheritance remain distinct. Companion availability comes from the existing catalog and package state; the Settings search index adds placement metadata, not a second package policy.

The actual-app `settings-navigation-integration.spec.mjs` and `settings-resource-lifetime.spec.mjs` use disposable servers and test canonical controls, history, drafts, retained selections and deferred HTTP boundaries. The existing `resource-profiles.spec.mjs` complements those intercepted race cases with server persistence checks. The navigator’s component fixtures cover keyboard and accessibility semantics. New modules and styles are included in the package and offline cache.

## Pi 1.2 theme compatibility

Bundled native theme JSON now uses `https://pi.dev/schemas/theme.schema.json`. Pi 1.2 rejects WebUI-only fields inside a native theme's `export` object at startup. The theme bundle publishes those fields separately in `webui-backgrounds.json`, outside its `pi.themes` directory. `readBundledThemes()` reads that optional file next to the themes directory and merges only `WEBUI_THEME_EXPORT_FIELDS` into catalog exports. Native export colors cannot be overridden by this metadata. Older bundles with inline background fields still load through the existing bundled-only compatibility path.

`tests/theme-contract.test.mjs` reads the published `schemas/theme.schema.json` first and falls back to the pre-1.2 schema location only on `ENOENT`. `tests/http-endpoints-harness.test.mjs` checks separate background metadata and rejects unrelated fields.

## Host-provided dependencies

Declare `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, and `typebox` as `peerDependencies` with a `"*"` range. Pi supplies them to extensions. Regular runtime dependencies can install duplicate Pi modules and trigger an extension warning. Keep versioned development dependencies for checkout tests and standalone CLI development, and regenerate the npm and Bun lockfiles after changing the manifest.

Run `node tests/host-peer-dependencies.test.mjs` to check the peer declarations and npm lockfile root.

## Tool and skill command ownership

WebUI does not register TUI `/tools` or `/skills` commands. The standalone `@firstpick/pi-extension-tools` and `@firstpick/pi-extension-setup-skills` packages own those commands and their Session, Global, and Model selector flow. Shared profile resolution, locking, and TUI selector components live in `@firstpick/pi-utils`. Browser-native tool and skill controls continue through `webui-rpc-helper.mjs` and the WebUI HTTP routes against the same saved state.

Focused contributor validation:

```bash
node tests/resource-tui-extension.test.mjs
```

## Append-system prompt picker contract

The browser exposes one global `APPEND_SYSTEM.md` override through the native selector flow in `public/app.js`:

- `openNativeAppendSystemSelector` opens the shared native command dialog, fetches `GET /api/append-system-files?tab=<id>` via `nativeCommandApi`, and renders the returned candidates through the shared `renderNativeSelectorItems` implementation (filter input and keyboard navigation included). Candidate labels are visible alias paths and warn that followed targets can be outside the displayed root. It marks the saved candidate `current`, marks `Use Pi default discovery` current when no valid override is saved, and shows an invalid saved `appendSystemPromptPath` as a disabled row with a diagnostic. Scan `diagnostics` render as a bounded note (first 20 entries, kind/path/message only); prompt file contents are never fetched.
- Selecting an item posts `POST /api/append-system-selection` with `{ tabId, path }` (`path: null` for Pi default discovery). The save itself never reloads a tab. Only a response with `changed: true` and `restartRequired: true` proceeds to `confirmAppendSystemRestart`, which asks through the shared `appConfirmText` confirmation and, on approval, reuses the standard active-tab reload path (`sendPrompt("prompt", "/reload", { targetTabId, throwOnError: true })`); reload errors are surfaced in the events log. Cancellation keeps the saved choice for the next manual reload or new tab.
- The command palette lists the action as `/append-system` so the flow stays reachable from the browser-native settings surface.

Endpoint data contract (server side owned by the discovery/persistence workstream): `GET /api/append-system-files?tab=<id>` returns `appendSystemPromptPath` (saved override or `null`), `roots` (`{ path, label }`), bounded `candidates` (`{ path, rootLabel }`), bounded `diagnostics` (`{ kind, path, message }`), and `limits`. Discovery follows symlinked roots, directory entries, and exact-visible-name file links, including external targets, while candidate identity remains the visible absolute alias. Canonical directory identities are internal cycle/deduplication keys only. A provenance-valid global choice outside the active tab's roots is included as one deduplicated `Saved selection` candidate. `POST /api/append-system-selection` accepts `{ tabId, path }` and returns the same scan payload plus `changed` and `restartRequired`; it never returns file contents. Changed selections must be candidates of a fresh active-tab scan, while the exact provenance-valid saved path may be submitted unchanged from another project.

The exact lexical global Pi default `path.join(homedir(), ".pi", "agent", "APPEND_SYSTEM.md")` is excluded during discovery before candidate-limit accounting. Existing and submitted selections equal to it are normalized to `null` default discovery, so they do not produce an invalid saved row or `--append-system-prompt` override. No other global, nested, or project-local candidate is excluded.

Private settings persist both `appendSystemPromptPath` and its lexical `appendSystemPromptRootPath`. Child launch revalidates lexical containment, the exact visible name, the depth-10 bound, and the final followed target's regular-file status. The followed target may be outside the saved root, while the visible saved alias is passed unchanged to Pi. Broken, inaccessible, and non-regular targets fail closed. This intentionally allows a link to scan or load a prompt outside the two visible roots; canonical target identity is not persisted, and the accepted retargeting/validation-to-open race remains.

Each successful WebUI-managed Pi launch captures its validated selected path as tab-local runtime metadata. `tabMeta.prompt` and detached-supervisor metadata use only `null` or `{ "kind": "append-system", "path": "<absolute visible path>" }`. The path is capped at 4096 characters and cannot contain C0 control characters (`U+0000`–`U+001F`) or DEL (`U+007F`); restored values must also have exactly those two fields, the known kind, and an absolute path, or normalization returns `null`. Discovery omits candidates with those controls, and fresh or restored selections containing them fail closed. Tabs created by older builds therefore restore without a custom-prompt claim. Supervisor hydration retains valid descriptors, while supervised replacement stays atomic and direct create, working-folder replacement, and full reload update the live tab only after the child emits its successful spawn event.

Direct-mode `pi_process_start` is emitted from that child `spawn` event. A failed spawn emits `pi_process_error` without a preceding start. A failed direct working-folder replacement retains the prior live cwd and prompt descriptor and leaves cwd-dependent watcher subscriptions on that prior cwd; cwd, activity, prompt, and watcher publication move together only after the replacement spawn succeeds.

This descriptor comes directly from the validated saved selection used while constructing that process launch. It is never reconstructed from current global settings or by scanning final child arguments, so later selection changes do not rewrite existing tabs and arbitrary launcher `--append-system-prompt` values remain outside this contract. Prompt file contents, inline launcher text, and unrelated arguments are not copied into the descriptor.

Focused contributor validation:

```bash
node tests/append-system-selection.test.mjs
node tests/append-system-http.test.mjs
node tests/append-system-selector-static.test.mjs
```

## API request trust gate

Every `/api/*` request passes `assertApiRequestAdmission(req, url)` in `bin/pi-webui.mjs` before any route, including remote-PIN and recovery routes, runs. It calls `evaluateApiRequestTrust(req, context)` from `lib/trust-boundaries.mjs`, which returns `{ allowed: true }` or `{ allowed: false, statusCode, reason, message }`. Checks run in this order, and the first failure wins:

1. **`host` (403):** `isAllowedHostAuthority()` accepts loopback authorities (`isLoopbackHostAuthority`), non-wildcard bind hosts (`currentHost`, `options.host`), interface addresses from `localInterfaceHostAddresses()` while `currentHost` is not loopback, and parsed `--allowed-host` / `PI_WEBUI_ALLOWED_HOSTS` entries. Bind hosts and interface addresses match any port. Allowed entries match any port when bare and the exact port otherwise (including `:80` and `:443`, which are never conflated with an omitted port). The message echoes the sanitized `Host` value and names both configuration sources.
2. **`origin` (403):** when `Origin` is present (all methods), its hostname and port must equal the validated `Host` authority. Scheme is deliberately not compared, so TLS-terminating proxies work. Opaque or non-HTTP origins fail.
3. **`fetch-site` (403):** on non-GET/HEAD requests, a present `Sec-Fetch-Site` must be `same-origin` or `none`. `Sec-Fetch-Mode` alone never marks a browser request, because Node `fetch` sends `sec-fetch-mode: cors`.
4. **`content-type` (415):** POST/PUT/PATCH/DELETE requests that declare a body (`Content-Length > 0` or any `Transfer-Encoding`) must use `application/json`. Bodyless callers such as `index.ts` `requestWebuiShutdown` and `pi-package-remote-webui` `openNetwork`/`closeNetwork` need no content type. Every current body-reading route uses `readJsonBody`, so there is no upload exemption.

`X-Forwarded-*` and `Forwarded` are never read. `localInterfaceHostAddresses()` returns IPv4 and IPv6 addresses (IPv6 bracketed, zone id dropped, at match time) and caches them for 2 seconds. It is intentionally separate from `localNetworkAddresses()`, which must stay IPv4-only because it builds the shareable `networkStatus().networkUrls`.

Route-specific contracts kept on top of the gate:

- `/api/themes/custom` maps gate rejections to `THEME_CROSS_SITE_BLOCKED` (origin or fetch-site) and `THEME_JSON_REQUIRED` (content-type); `requireCustomThemeJsonRequest` still requires JSON even without a body.
- `requireAppendSystemRequest` still requires a loopback `Host` and rejects cross-site `Sec-Fetch-Site` on GET discovery.
- Workflow-policy and session-summary mutations no longer carry route-local copies of the gate; their 415/403 behavior comes from the shared gate.

`requireLocalhostRoute(req, pathname)` throws a plain `Error` (HTTP 500) when `pathname` is missing from `LOCALHOST_ONLY_POST_ROUTES` (defined canonically in `lib/server/route-policy.mjs` and re-exported by `lib/trust-boundaries.mjs`), so a forgotten registry entry cannot silently drop the localhost guard. GET-only checks such as `/api/update/startup-probe` are enforced via `ROUTE_POLICIES` and `requireLocalhost()` directly rather than `LOCALHOST_ONLY_POST_ROUTES`. `tests/native-parity-harness.test.mjs` scans the server for handlers that call `requireLocalhostRoute(req, url.pathname)` and asserts each path is registered.

For the OMP backend, `enforceRoutePolicyPreamble()` runs right after `shouldChallengeRemoteAuth()`, returning 501 for Pi-management routes without letting unauthenticated remote clients probe the backend.

## SSE lifecycle, atomic tab transitions, and canonical route policy

### SSE `/api/events` ordering and cleanup

`GET /api/events` registers `req`/`res` disconnect listeners before awaiting `resolvedPiRuntimeVersions()`, then rechecks disconnection, socket liveness, and tab existence before writing headers or registering the client in `tab.sseClients`. The initial `: connected\n\n` comment and `webui_connected` payload (including `bootIdentity`) are coalesced into one write inside `res.cork()`/`res.uncork()` so the first TCP chunk deterministically carries `webui_connected` before live tab events. Each connected client stores its `.unref()`'d keepalive interval on `client.keepAliveTimer`, and `evictSlowSseClient(client)` in `lib/server/sse-delivery.mjs` clears both `backpressureTimer` and `keepAliveTimer`. All SSE teardown paths (`closeTab`, `discardTab`, `closeSseClientsForRebind`, `closeSseClientsForRemoteAuthChange`, `shutdown`, and request close) route through `evictSlowSseClient(client)`. `sendJson` and `sendError` guard against `res.headersSent || res.writableEnded || res.destroyed` so post-header errors end safely without throwing `ERR_HTTP_HEADERS_SENT`.

### Atomic tab transitions, activity hygiene, and background loops

`beginTabTransition(tab, kind)` enforces a per-tab transition lock and generation shared across `restartTabRpc`, `performTabCwdUpdate`, and `closeTab`: concurrent reload or working-folder transitions fail with 409, and `closeTab`/`discardTab` immediately invalidate any in-flight transition so a late spawn is stopped and never attached to a closed tab. Both `restartTabRpc` and `performTabCwdUpdate` pre-validate state/CWD/launch resolution before tearing down tab state, retain `tab.rpcUnsubscribe` until replacement commits, and in direct mode await confirmed `oldRpc.stop()` termination before spawning a replacement `PiRpcProcess` (refusing replacement with 502 if termination fails so two children never write the same `--session` file concurrently). `writeForkedSessionFromEntries` ensures the parent session directory exists before writing forked `.jsonl` files.

RPC send error handlers (`handlePromptRequest`, generic POST dispatch, and `handleActionFeedback`) clear `tab.activity.isWorking` only on definite pre-send failures (`isDefinitePreSendRpcError`: transport not running, admission fence, or pre-write serialization errors) and preserve working state on unknown-outcome timeouts (`PI_RPC_STDIN_WRITE_TIMEOUT`, `RPC_SUPERVISOR_REQUEST_TIMEOUT`, RPC response timeouts). Background native update admission (250 ms) and update-job recovery (1,000 ms) loops run as non-overlapping `.unref()`'d self-rescheduling timers cancelled during `shutdown()`, and the Pi update-job poller is skipped under `--agent omp`.

### Canonical route policy registry

`lib/server/route-policy.mjs` is the single source of truth for guarded route metadata across files, tabs, updates, and system/network endpoints (`ROUTE_POLICIES`, `LOCALHOST_ONLY_POST_ROUTES`, `matchRoutePolicy`, `enforceRoutePolicyPreamble`). `lib/trust-boundaries.mjs` imports and re-exports `LOCALHOST_ONLY_POST_ROUTES` directly from `lib/server/route-policy.mjs`. `bin/pi-webui.mjs` enforces `enforceRoutePolicyPreamble()` once at `/api/*` dispatch after remote PIN auth while preserving route handler bodies and exact pre-existing status codes and messages. `GET /api/tabs` also returns HTTP 503 until `startupProbeReady` is set after initial tab restoration completes, preventing reconnecting browsers from retiring live drafts or prompt history against empty or partial startup snapshots.

### Supervisor socket fallback, transport hardening, and helper modules

- `lib/rpc-supervisor-state.mjs` exposes `inspectSupervisorState()` (keeping `readSupervisorState()` compatible) and keeps the legacy `<agentDir>/webui/rpc-supervisor-<scope>.sock` path whenever it fits within the OS `sun_path` limit (107 bytes on Linux, 103 bytes on other POSIX). Only when that path exceeds the limit does it fall back to an `lstat`-verified `0700` per-user runtime directory (`$XDG_RUNTIME_DIR/pi-webui` or `os.tmpdir()/pi-webui-<uid>`), while validating and adopting/cleaning up scope-bound recorded sockets across environment transitions. Unreadable/corrupt state with a live supervisor PID fails closed instead of overwriting.
- `lib/process-tree.mjs` tracks process groups even after the leader exits (`terminateProcessGroup`, `processGroupExists`, `stopProcessTree`), used by `bin/pi-webui-rpc-supervisor.mjs`, `lib/server/rpc-transports.mjs` (detached direct `PiRpcProcess` with `stdin` error handling, bounded drain, and FIFO dispatch), and `lib/server/git-mutations.mjs`.
- `lib/server/workspace-files.mjs` serializes saves per canonical target, returns opaque SHA-256 `revision` tokens round-tripped via `expectedRevision` by `public/project-file-viewer-controller.mjs` (preserving legacy `mtimeMs` compatibility with a sub-5 ms overlap guard), re-checks captured workspace CWD before writing, and uses unique `"wx"` temp files. `lib/live-directory-watcher.mjs` pools one recursive `fs.watch` per canonical root (keyed by `watch` implementation via `WeakMap`) across `git-live-watcher.mjs` and `workspace-files-live-watcher.mjs`, evicting closed native watchers cleanly; on Linux, real recursive watches enforce the shared watch budget (`1,024` per root, `8,192` per pool, reclaiming sibling non-root subdir watches before rejecting new roots with `ENOSPC`), attach only the root synchronously, watch the `.git` metadata subtree before general workspace directories, skip `node_modules`/`.git/objects`/caches and symlinks, reconcile deleted/replaced directory inodes on `rename`, and fall back to coalesced parent rescans under discovery bursts so opening tabs in large directories never blocks the event loop or exhausts kernel `max_user_watches`.
- `lib/rpc-supervisor-protocol.mjs` `frameReader()` tracks UTF-8 frame byte length incrementally across chunks (`O(N)` instead of rescanning the accumulated prefix per chunk), and `lib/server/session-history.mjs` + `bin/pi-webui.mjs` defer `primeTabRpc` with a 15 s startup timeout for opened saved sessions (including saved `no-project` threads) so `POST /api/tabs/history` never blocks on Pi boot or times out background priming at 1.5 s.
- `lib/webui-helper-core.mjs` composes `lib/helper/pi-session-shims.mjs` (shared `AsyncLocalStorage` session context + once-per-method diagnostics for missing Pi prototype methods), `lib/helper/resource-sampling-policy.mjs` (host-neutral, zero Pi runtime imports), and `lib/helper/subagent-observer.mjs`.

### Browser resilience, tab-scoped retirement, and Git footer controller

- `public/api-recovery.mjs` owns bounded per-call overridable GET/HEAD deadlines (covering both headers and body reads so timeouts escape `.catch(() => ({}))`), caller-abort composition, and `HEALTH_PROBE_TIMEOUT_MS`. `public/app.js` syncs `bootIdentity` from `webui_connected` and `/api/health`, handles `webui_tab_closing` / `webui_cwd_change_failed` / `pi_stdin_error`, preserves promoted-tab text on `/api/model` failure in `sendEmptyStartPrompt`, and retries `GET /api/tabs` HTTP 503 boundedly during initial boot (`refreshTabsDuringStartup`).
- `public/tab-scoped-state.mjs` (`createTabScopedRegistry`) registers every per-tab collection, timer map, and disposer alongside its declaration in `public/app.js` and `public/git-footer-controller.mjs`, retiring closed tab IDs on authoritative `syncTabMetadata` snapshots while isolating per-entry errors and ignoring incomplete snapshots (`startupReady === false` / `complete === false`).
- `public/git-footer-controller.mjs` (`createGitFooterController`) owns the six `gitFooter*ByTab` collections, Pi calibration refresh timers, payload settlement/fallback/caching, draft preview, sync actions, branch/worktree picker, context menu, and visibility dialog using `{ getContext, isCurrent, isAlive, tabScopedState }`.
- All three modules are precached in `public/service-worker.js` `APP_SHELL` and verified by `tests/asset-manifest-coherence.test.mjs`, `tests/api-recovery.test.mjs`, `tests/tab-scoped-state.test.mjs`, `tests/git-footer-controller.test.mjs`, `tests/browser/api-recovery.spec.mjs`, and `tests/browser/tab-state-retirement.spec.mjs`.

### Focused validation

- `tests/route-policy.test.mjs`: single-source-of-truth identity checks, table integrity, and real-HTTP local-vs-remote Pi and OMP matrices.
- `tests/tab-lifecycle-failures-harness.test.mjs`: delayed-exit and SIGTERM-ignoring direct reload/CWD sequencing, failed-stop refusal, failed-reload listener preservation, concurrent transition 409/close races, pre-send vs unknown-outcome timeout activity checks, early SSE disconnect hygiene, and post-header response guards.
- `tests/sse-backpressure-harness.test.mjs`: deterministic first-frame `webui_connected` delivery and slow-client eviction.

### Draft routing

`getRequestedTab()` keeps the legacy first-tab fallback only when no tab id and no draft marker are present. `draft=1` (query) or `draft: true` (body) without a tab id throws 409, because a draft has no tab and the fallback would act on an unrelated one. `optionalRequestedTab()` and `GET /api/themes` return `null` for drafts instead, so draft-safe reads keep working. `requestedTabOrDraftTarget()` resolves the draft `cwd` through `resolveCwd()` (relative to `options.cwd`, `~` expanded) and rejects any path that `resolveNoProjectWorkspace()` classifies as, or refuses as, a managed No Project folder.

### Tests

- `tests/request-trust-gate.test.mjs`: unit matrix for parsing, allowed-host normalization, Host/Origin/Sec-Fetch-Site/Content-Type decisions, spoofed forwarding headers and the fail-closed localhost registry.
- `tests/http-mutation-admission-harness.test.mjs`: real server on a wildcard and a loopback bind, including invalid startup configuration, IPv4/IPv6 interface Hosts, TLS-proxy Origins, bodyless CLI shapes, draft 409/null routing and No Project draft rejection. Cases that need an external interface print `SKIP:` and are listed in the final line.
- `tests/http-endpoints-harness.test.mjs` and `tests/append-system-http.test.mjs` cover the preserved route contracts.

## Shell rollout initialization

Immediately after CLI and startup-CWD validation, before service construction, registry initialization or restore reads, the server calls initializeWebuiShellRollout from the canonical settings store. Prior-use evidence includes the default settings root, legacy config root, XDG Web UI state, configured agent Web UI state and explicit fast-pick, optional-feature migration and restore paths. Only absence proven under the bounded sibling initialization lock can qualify a default root as fresh. Custom settings targets and ambiguous evidence cannot establish freshness. The existing settings lock and private atomic writer persist the raw-preserving version-1 shellRollout marker without changing settings schema 8, layout v3 or layout revisions. Generic settings reads never initialize the marker.

GET /api/interface-preferences adds only validated shellRolloutCohort metadata. The existing PUT allowlist rejects cohort and marker fields. Browser hydration is outside the layout revision/generation fences and performs no preference write; the original read status remains separate from the effective layout. Late metadata cannot override an explicit choice. Existing startup migration of missing durable layout fields remains independent. Recovery URLs and independent mobile modes retain precedence.

On desktop, `syncLayoutChoice()` checks the browser flag `pi-webui-layout-choice-made-v1` independently of the server cohort and saved layout. Recovery mode and embedded splits bypass the dialog. Only a preview selection sets the flag to `1`, after `saveFocusedShellPreferences` succeeds. If the flag write fails, the selected layout remains saved and the user can retry. Dismissing the dialog defers it for the page lifetime.

Both previews use the same 1280 × 800 sample conversation. Capture them with disposable data and keep both WebP files in the service worker manifest. `tests/browser/shell-rollout.spec.mjs` covers existing and new users, storage failures, reloads, cross-tab updates, delayed metadata and viewport changes. Tests that start after a user has answered use `tests/browser/returning-browser-fixture.mjs` to seed only the completion flag.

The initializer preserves valid markers, leaves invalid/future own markers untouched, migrates applicable legacy data before any marker-only write, and returns unknown after failed proof or persistence. A crash after root creation leaves conservative established state on the next startup. Unit fault/race tests live in server-shell-rollout.test.mjs; whole-app startup, browser hydration and platform acceptance remain separate gates.

## Agent settings tools

The shared RPC helper registers both tools in Pi and OMP tabs. `webui_get_settings({})` returns the saved `sessionDefaults`, `outputModeDefault`, `layout` and `layoutRevision` as JSON text and structured details. The response deliberately projects only normalized preferences. The store also preserves unrelated private fields.

`webui_set_settings` accepts a nonempty partial update of up to 32 KiB. For example, pass `{"sessionDefaults":{"thinkingLevel":"medium"},"outputModeDefault":"compact-v1"}`. The session fields are `model` with `provider` and `modelId`, `thinkingLevel` and `thinkingOutputVisible`. Each accepts null for inheritance. Confirm model changes before acquiring the lock. For a layout patch, pass the last `layoutRevision` as `expectedLayoutRevision`. A stale revision rejects the whole update.

The HTTP handlers and tools share validators in `lib/server/settings-patches.mjs` and the locked store. On a successful `webui_set_settings` completion, the server reads the store again, refreshes output and draft defaults, and sends `webui_settings_saved` for browser reconciliation. The tool result itself never sets server state.

Run `node tests/webui-settings-tools.test.mjs` for registration, validation, confirmation, privacy and concurrent writes. Run `node tests/webui-defaults-http.test.mjs` for the live server, draft and new-tab behavior with a disposable RPC child.

## Web UI settings write lock

`lib/server/settings-store.mjs` owns generic normalization, migration, locking and atomic persistence. `lib/git-workflow-preference-values.mjs` owns pure Git preference values. The former `lib/git-workflow-preferences.mjs` path retains its Git read/write wrappers and re-exports the same store bindings, so mixed imports share one update queue. The server imports generic settings directly from the store. Storage paths, schema 8 and layout v3 remain unchanged.

`updateWebuiSettings` serializes same-process updates and uses per-writer records under `<settings-file>.lock` for cross-process writes. A process can exit after creating its record but before writing valid JSON, leaving an empty file. Lock acquisition removes incomplete records immediately when their PID is dead. It gives a live writer a one-second grace period, then removes records that are still empty or malformed so one interrupted write cannot block every later settings save.

Focused contributor validation:

```bash
node tests/server-settings-store.test.mjs
node tests/webui-settings-locking.test.mjs
```

## Backend service ownership

`lib/server/workspace-files.mjs` owns workspace containment, tree/search limits, file reads and mutations, strict AUR report reads, and editor selection. The entrypoint retains route authorization, body limits, requested-tab selection and error envelopes. A single factory receives the validated default directory and shared Git read functions.

`lib/server/git-reads.mjs` owns bounded Git reads, porcelain parsing, change/commit payloads and Files status/ignore decorations. Its read commands preserve optional-lock suppression and output bounds; mutations and watcher ownership remain separate. Both services retain their previous payloads and error behavior. Focused contracts live in `server-workspace-files.test.mjs` and `server-git-reads.test.mjs`; the HTTP harness and Project browser scenarios verify their integration.

`lib/server/app-runners.mjs` owns runner detection, configuration, process execution, stdin, output and context transfer. Its one service instance keeps caches while each real tab retains its run record and timers. HTTP guards and tab/working-directory/shutdown call sites remain in the entrypoint. The service uses the existing process-tree and terminal-reducer modules; hiding a view does not stop a runner. `server-app-runners.test.mjs` covers disposable processes, and `app-runner-process-tree-harness.test.mjs` checks lifecycle integration.

`lib/server/git-mutations.mjs` owns staged-content approval hashing, Git/gh command serialization and mutation payloads. `git-worktree-sessions.mjs` owns worktree/session handoffs, staged transfer and live-tab removal refusals. `git-generation.mjs` owns generation reservations, artifact readiness, fallback settlement and replay. The entrypoint awaits each extracted workflow mutation inside its existing error-envelope boundary. Both generation and command cancellation run before their results are combined. The original tab records and explicit RPC event order remain authoritative.

`conversation-mode.mjs`, `conversation-voice.mjs` and `codex-fast-mode.mjs` adapt the existing companion command/status contracts. The server retains route authentication, originating-tab selection and body limits. Voice keeps consent checks, provider bounds and command-only shared Piper configuration writes; speed changes require the extension's confirmed status.

`rpc-transports.mjs` supplies one stable direct/supervised class pair. `sse-delivery.mjs` owns bounded writes, backpressure and output-mode barriers on the original client records. `helper-requests.mjs` owns correlated helper acknowledgments on real tab maps, and `extension-ui-requests.mjs` owns blocking approval tracking/replay/cancellation with original request IDs. Factories create no processes or listeners until used. Supervisor discovery, replay reconciliation, update admission, shutdown policy, HTTP routing and the explicit event pipeline remain in their existing owners. The upstream helper's resource/subagent hooks are unchanged.

The `server-*.test.mjs` suites verify these service contracts. `git-workflow-dispatch.test.mjs` covers asynchronous mutation error envelopes and cancellation ordering. The HTTP, staged-content, durable-supervisor, transport-hardening and SSE-backpressure harnesses verify the composed server. Extraction changes no storage path, wire protocol or browser asset revision.

## File viewer responsive layout

In Compact, `shell-workspace.css` uses the width left after navigation and Inspector take their space. A single conversation reserves 384 pixels for chat plus the column gap. At 800 pixels or less, the viewer stacks below chat and its width handle disappears. Terminal splits retain their existing layout.

`fileViewerMaxWidth()` mirrors the chat minimum and gap. A single `ResizeObserver` tracks changes to the workspace when a side panel moves. The separator reports rendered pixels. Layout changes, canceled drags and gestures that cannot move the divider preserve the saved width. Refreshes use the active drag width, saved width or default in that order.

File search keeps the native text selection for copying. While the search input has focus, selection events leave the comment toolbar closed. The stacked viewer uses a shorter header and hides the expanded help and metadata to leave room for the editor.

`tests/browser/project-file-composer-layout.spec.mjs` uses the isolated session fixture to check composer hit targets, unsent drafts, visible search matches, manual selection and Send, preview, file saves and resizing. It checks the separator against rendered dimensions after both window and side panel changes. The cancellation case injects a `pointercancel` event during a mouse drag.

```bash
node node_modules/@playwright/test/cli.js test --project=chromium --workers=1 tests/browser/project-file-composer-layout.spec.mjs
```

## File viewer image contract

`GET /api/files/content` keeps workspace-path confinement and the shared 2 MiB `FILE_VIEWER_MAX_BYTES` cap before reading either text or images. Text responses use `kind: "text"` with UTF-8 `content` and `language`. The explicit extension allowlist maps `.png`, `.jpg`/`.jpeg`, `.gif`, `.webp`, and `.avif` to fixed MIME types; those responses use `kind: "image"`, `mimeType`, and base64 `data` without decoding the bytes as UTF-8. SVG and all unlisted binary formats continue to return `415` through the text/binary guard.

The browser accepts the same fixed MIME allowlist, creates an in-memory data URL, and renders it only in the dedicated `fileViewerImage` surface. Image viewer state is read-only with Source, Save, text search, and text-selection sending unavailable. Git opens may retain Changes mode and switch back to the image preview. Reset and non-image rendering remove the image element's `src` and alternative text so stale payloads are not retained in the DOM.

Focused contributor validation:

```bash
node --check public/app.js
node --check bin/pi-webui.mjs
node tests/file-viewer-image-static.test.mjs
node tests/git-panel-file-preview-static.test.mjs
node tests/file-viewer-search-static.test.mjs
node tests/http-endpoints-harness.test.mjs
```

## Main output loading feedback

Every `refreshMessages(tabContext)` call acquires its own object token in `mainOutputLoadingRequests` before requesting a transcript snapshot or delta and releases that exact token in `finally`. Visibility is derived only from tokens whose copied tab context still matches the active tab generation. This prevents an old tab response or one of several overlapping refreshes from hiding the current request’s status.

The transcript receives `aria-busy` immediately. The inline `#mainOutputLoading` status waits 120 ms before becoming visible, avoiding flashes on fast local responses while preserving polite assistive-technology state. It shares `.footer-status-host` with `#statusBar` and is positioned absolutely above the footer, so showing it does not resize the transcript. The newest active request supplies the visible label and updates it as the request checks for a delta, falls back to a complete transcript, and renders the result.

The status remains non-modal and pointer-transparent. Cached transcript content and controls remain interactive while the overlay is visible. The global reduced-motion policy reduces its spinner to one effectively static iteration. Dedicated subagent output hides this main-transcript status.

Focused contributor validation:

```bash
node --check public/app.js
node tests/main-output-loading-static.test.mjs
```

The focused test protects DOM/ARIA semantics, plain-language stage labels, tab-generation and overlap ownership, `try`/`finally` cleanup, non-modal styling, reduced motion, placement above the footer in standard and Sidebar layouts, dedicated-subagent hiding, documentation, and browser/PWA cache revisions.

## Fenced code syntax highlighting

`public/syntax-highlight.mjs` is a dependency-free leaf module with no imports and no DOM access. It exports `MAX_SYNTAX_HIGHLIGHT_CHARACTERS` (50,000), `MAX_SYNTAX_HIGHLIGHT_LINES` (2,000), `SYNTAX_LANGUAGE_ALIASES`, `SUPPORTED_SYNTAX_LANGUAGES`, `normalizeSyntaxLanguage(language)`, and `tokenizeCode(code, language)`.

`tokenizeCode` returns an array of `{ type, text }` objects using a closed vocabulary: `plain`, `comment`, `keyword`, `function`, `variable`, `string`, `number`, `type`, `operator`, and `punctuation`. Twenty-three canonical profiles are driven by declarative data (keyword/type sets, comment prefixes, quote and section rules) plus dedicated bounded scanners for diff and markup. Alias lookup uses `Object.prototype.hasOwnProperty` so inherited names such as `constructor` or `__proto__` cannot resolve to a profile.

### Invariants

- **Source fidelity.** Concatenating every emitted token's `text` reproduces the normalized source string exactly. Adjacent same-type tokens are coalesced and empty tokens are never emitted. This keeps copy, transcript search, and text selection byte-identical to the previous plain rendering.
- **DOM safety.** `appendMarkdownCodeTokens` in `public/app.js` renders `plain` tokens as `document.createTextNode(...)` and every other token as `make("span", ...)`, which assigns `textContent`. No source string reaches `innerHTML`, `insertAdjacentHTML`, or `transcriptRenderer.replaceHtml`, so HTML-looking code such as `<img onerror=...>` stays inert text.
- **Bounded cost.** Tokenization is a single linear scan with no backtracking-prone regular expressions. Input above either cap returns one exact `plain` token, which bounds repeated re-tokenization of an open fence during streaming reconciliation.
- **Graceful fallback.** An unknown or missing language returns one exact `plain` token, so unrecognized fences render exactly as before.

### Integration points

`appendMarkdownCodeBlock` is the only call site; the Mermaid branch runs first and is unchanged. `applyTheme` maps the nine Pi theme syntax tokens (`syntaxComment` … `syntaxPunctuation`) to `--syntax-*` CSS custom properties, and `public/styles.css` colors `.markdown-code .syntax-*` from those variables with `var(--ctp-*)` fallbacks for the pre-theme paint. Because the module is imported eagerly by `public/app.js`, `/syntax-highlight.mjs` must stay in the service-worker `APP_SHELL`; `tests/syntax-highlighting-static.test.mjs` enforces that closure for every eagerly imported `./*.mjs` specifier.

### Testing

```bash
node tests/syntax-highlight.test.mjs
node tests/syntax-highlighting-static.test.mjs
```

`tests/syntax-highlight.test.mjs` covers all 23 profiles and 58 aliases with exact round-trip assertions, representative token classes, prototype-pollution-style alias names, malicious-looking markup source, non-string input, and exact/over-limit character and line boundaries. `tests/syntax-highlighting-static.test.mjs` covers renderer wiring, the absence of HTML sinks, theme-token mapping against `THEME_TOKEN_GROUPS`, CSS fallbacks, app-shell closure, and documentation coverage. Asset and cache-manifest coherence (`APP_SHELL` completeness, static imports, `index.html` references, and valid `CACHE_NAME` format) is enforced centrally by `tests/asset-manifest-coherence.test.mjs` rather than literal version pins in individual static tests; full production JS/MJS syntax checking is enforced by `tests/syntax-check.mjs`.

## Queue assertion performance

`tests/queue-edit-reorder-static.test.mjs` checks the activity queue's `onBeforeOpen` callback before accepting its competing-menu closures. The previous global greedy regex took 44.021 seconds in an isolated assertion profile because it searched the full application for eight ordered calls. The check now extracts the named controller and its flat callback body, then checks each complete call line in order. The focused test completes in about 0.1 seconds on the same host.

Negative controls remove each of the eight calls, move it to another callback or controller, and swap each adjacent pair. Every control must fail the same assertion used for the real source. The extractor deliberately rejects nested callback blocks; a future callback restructuring must update this check explicitly. This is a source-wiring check, not browser interaction coverage. Product code and the complete-suite assertions are unchanged.

## RPC delta and final-message contracts

`createToolCallStreamTracker` in `public/stream-output-controller.mjs` tracks tool identities and argument previews by message-local `contentIndex`. It accepts current `toolcall_start` IDs/names and legacy indexed partial snapshots, and retains identity across bare argument deltas. Unidentified calls stay hidden until metadata arrives, normally in `toolcall_end` on Pi 0.84. Intercom calls remain hidden and their argument text is not retained. Each message holds at most 128 calls with at most 262,144 UTF-16 code units per argument preview; excess live data waits for the completed transcript. Message boundaries and browser stream resets clear this state independently of transient card removal.

`lib/thinking-stream-recovery.mjs` only fills missing `thinking_end` content from active deltas. Explicit block snapshots, including empty and shortened text, replace the draft. `message_end.message` passes through unchanged, and fetched history bypasses streaming recovery. The server retains no completed-thinking cache. Normal and compact browser renderers clear an existing thinking surface on an explicit empty block correction.

Focused checks are `node --test tests/tool-call-stream.test.mjs tests/thinking-stream-recovery.test.mjs tests/fast-output-live.test.mjs` and the Chromium Intercom conversation-viewer test. The latter emits metadata only on the tool start, then bare argument deltas, and checks that no Intercom content flashes in the main transcript.

## Streaming performance diagnostics and workloads

The bounded frame queue in `public/stream-output-controller.mjs` emits timing fields only when an `onDiagnostic` hook is installed. Receipt timestamps survive adjacent-delta merges, and each `batch` record includes the oldest source event's `maxAgeMs` plus synchronous sink/follow work as `drainMs`. The controller accepts injectable frame, pressure-task, and clock hooks for deterministic tests; when diagnostics are disabled, it performs no clock reads. Supported message-update envelopes are measured by a JSON-equivalent UTF-16 walker, and adjacent delta merges add only escaped payload bytes while adopting the latest envelope. Unknown structured values retain a conservative one-time serialization fallback.

Primary queue entry/byte limits are unchanged. First non-coalescible pressure may occupy one explicit urgent entry (at most one primary byte-limit event) and schedules a zero-delay pressure task rather than rendering inside the EventSource callback. A second same-task pressure event synchronously drains primary then urgent entries in source order. Semantic barriers, cancellation, owner checks, and oversize direct application retain synchronous lossless behavior. `pendingCount()`, `pendingBytes()`, and `limits()` include the urgent slot explicitly.

`public/stream-render-scheduler.mjs` owns the independently tested normal text/thinking formatting cadence. The first eligible output renders immediately; sustained requests are latest-wins at a measured 40 ms interval. `text_end`, `thinking_end`, tool/lifecycle boundaries, output-mode transitions, reconnect/disconnect, user cancellation, and visibility transitions synchronously flush pending formatting. Compact mode keeps its independent 100 ms scheduler. Follow-scroll is requested only after the corresponding normal formatter has committed its DOM update.

The browser's existing local-only stream isolation ledger is enabled with `?streamIsolationDebug=1` or `globalThis.__PI_STREAM_ISOLATION_DEBUG__ = true` before app startup. Ledger version 2 keeps bounded records and adds high-water counters for batch latency/drain duration, receipt-to-next-paint opportunity, transcript/current-message DOM nodes, derived-text scan bytes/time, syntax-tokenization bytes/time, Markdown commit duration, mutable-tail bytes/kind, long tasks, long animation frames, focus loss near stream batches, detached-mode scroll movement, render scheduler flush/defer counts, and pressure-deferred/synchronous-fallback counts. Unsupported Performance Observer entry types fail closed and leave their counters at zero. No records leave the browser.

`public/stream-derived-output.mjs` owns the pure incremental todo/thinking/final-output state. Normal text deltas scan only their appended suffix. Snapshots, output-mode changes, reconnect/disconnect, settlement, todo-capability changes, and any derived-prefix divergence rebuild from the full authoritative parser. Debug mode shadows each incremental result against that parser; `derive-fallback` and `derive-shadow-mismatch` ledger records expose recovery, while `derive.bytes` reports the code units actually scanned rather than the accumulated message size. `tests/stream-derived-output.test.mjs` checks authoritative equivalence at every code-unit split across todo, fence, CRLF, nested/consecutive thinking, channel-tag, partial-delimiter, and Unicode cases.

`public/stream-markdown-tail.mjs` advances blank-line and fenced-block boundaries from only the appended suffix. `transcript-renderer.mjs` retains that opaque scanner state per surface and remains the sole mutation/selection owner. Incomplete fences use one mounted plain-code subtree and never invoke syntax tokenization or Mermaid rendering; closing the fence or completing text/thinking performs the authoritative Markdown render once. Ambiguous non-code tails above 16 KiB use one append-only plain live node until a safe boundary or completion restores full Markdown semantics. Divergence resets the scanner and renderer authoritatively. `markdown-commit` diagnostics expose `boundaryScannedChars`, `reusedTail`, and `authoritative` for count-based checks.

Deterministic generators in `tests/fixtures/streaming-workloads.mjs` cover small text deltas, long unbroken paragraphs, open fences below and above syntax-highlight bounds, thinking streams, mixed semantic barriers, non-coalescible overflow bursts, hidden-tab/foreground reconciliation, and 1,000 retained messages alongside an active stream. `tests/stream-output-workloads.test.mjs` verifies exact output, order, source accounting, queue bounds, latency fields, oldest-receipt preservation, oversize-event behavior, retained-transcript immutability, authoritative hidden-output catch-up, and zero diagnostic-clock reads when instrumentation is disabled.

Focused contributor validation:

```bash
node --check public/app.js
node --check public/stream-derived-output.mjs
node --check public/stream-markdown-tail.mjs
node --check public/stream-output-controller.mjs
node --check public/stream-render-scheduler.mjs
node tests/stream-derived-output.test.mjs
node tests/stream-markdown-tail.test.mjs
node tests/transcript-markdown-tail.test.mjs
node tests/stream-render-scheduler.test.mjs
node tests/stream-output-controller.test.mjs
node tests/stream-output-workloads.test.mjs
node tests/stream-output-isolation-static.test.mjs
node tests/streaming-ui-coupling.test.mjs
```

For a reproducible Chromium sample with the opt-in ledger enabled, close unrelated CPU-intensive work and run:

```bash
npx playwright test --project=chromium tests/browser/stream-output-isolation.spec.mjs --grep "Chromium streaming baseline"
```

The focused baseline tests exercise hidden-tab authoritative recovery and a 1,000-message transcript with a 1,000-delta active fenced-code stream. The runner preserves the `WS0_STREAMING_BASELINE` record and also prints `WS2_STREAMING_CANDIDATE` with boundary-scan characters, authoritative/reused-tail commits, and total Markdown/tokenization durations. The deterministic WS2 gates require one authoritative tokenizer call for the closed fence and no committed-prefix boundary rescan; event order, output hash, focus, and detached scroll remain strict.

The separate `WS3 paced cadence and slow-renderer queue pressure remain bounded` Chromium case emits 1,000 indexed text deltas in paced chunks, then an alternating non-coalescible burst while injecting an 8 ms frame delay. It prints `WS3_STREAMING_CANDIDATE` with transport/batch/render counts, receipt-to-paint samples, pressure fallback counts, queue high-water, exact output hash, and continuity counters. Deterministic gates require cadence deferral, fewer formatting flushes than source applications, one bounded urgent entry, both deferred and repeated-pressure fallback paths, exact index/hash continuity, and zero focus or detached-scroll regressions. Preserve these JSON records with command exit codes in the workstream handoff. Durations are local measurements rather than CI gates and may vary with host load.

`tests/stream-markdown-tail.test.mjs` reference semantics are the authoritative specification of the streaming boundary behavior going forward, anchored by the browser exact-output hash gate.

## Runtime caching, pre-warming, and DOM fast paths

Several hot paths keep bounded in-memory caches or skip redundant work while preserving exact invalidation and DOM contracts:

- **Static asset delivery (`bin/pi-webui.mjs`)**: `serveStatic()` deduplicates concurrent disk loads (`staticAssetLoadInflight`) and coalesces in-flight Brotli/gzip compression promises (`brPromise`, `gzPromise`). Right after `listenWithRetry()`, `prewarmCriticalStaticAssets()` asynchronously loads and compresses `index.html`, `app.js`, `styles.css`, and top-level `public/*` modules so the first cold HTTP request hits pre-compressed buffers. `index.html` responses also attach `Link: <appSrc>; rel=modulepreload` derived from the `data-app-src` attribute instead of adding an early `<link>` tag to `index.html`, preserving the boot-loader ordering assertion in `tests/boot-failure-diagnostics.test.mjs`. Dynamic JSON responses use Brotli quality 2 and gzip level 3.
- **SSE broadcast fanout (`lib/server/sse-delivery.mjs`)**: `broadcastSseToClients()` encodes each SSE frame and computes `Buffer.byteLength(frame)` at most once per distinct client `activeMode` and evaluates `isOutputModeSemanticBarrier(event)` once per broadcast.
- **Workspace session summaries (`lib/workspace-session-summaries.mjs`)**: `discoverPersistedWorkspaceSummaries()` runs bounded parallel `stat()` (concurrency 16) and file reads (concurrency 8), pre-filters raw UTF-8 line buffers with `Buffer.indexOf()` so only line 0 and summary/session-info lines are `JSON.parse()`d, and maintains a 256-entry LRU cache keyed by `(filePath, size, mtimeMs, ino, maxFileBytes, maxLineBytes)` so appends and atomic inode replacements invalidate immediately.
- **Workspace file search and tree stats (`lib/server/workspace-files.mjs`)**: `statFileTreeEntries()` skips redundant `realpath()` on non-symlinks when the parent directory is already canonicalized inside `realRoot`. `getFileSearchData()` walks directories with bounded concurrency (16), classifies non-symlinks via `dirent` methods without `stat()`ing non-matches, and stats only matching entries (concurrency 32) while keeping symlink boundary (`outsideRoot`) and cycle (`visitedRealDirs`) enforcement intact.
- **Git reads (`lib/server/git-reads.mjs`)**: `getGitRoot()` deduplicates concurrent lookups and caches existing roots for 5 seconds (128-entry LRU, gated by a `.git` `stat()` check so mocked paths never hit stale cache). `readWorkspaceGitStatusIndex()` coalesces in-flight `git status` spawns. `readWorkspaceGitIgnoredPaths()` uses a 256-entry LRU invalidated by a `stat()` fingerprint of ancestor `.gitignore` files and `.git/info/exclude`. `readGitPanel()` and `readGitChanges()` consolidate status/branch/untracked scans into a single `git status --porcelain=2 --branch -z` parsed by `parseGitPorcelainV2Status()`, cache `git log -n30` history keyed by exact `.git/HEAD` + resolved ref OID (or `packed-refs` mtime/size), and read untracked entries with concurrency 16.
- **Settled session loading, history scanning, and snapshot reconciliation (`bin/pi-webui.mjs`, `bin/pi-webui-rpc-supervisor.mjs`, `lib/server/rpc-transports.mjs`, `lib/server/session-history.mjs`, `lib/server/session-history-scanner.mjs`, `public/app.js`, `public/shell-navigation-resize.mjs`, `public/shell-inspector-resize.mjs`)**:
  - `readSavedSessionSnapshot()` streams saved JSONL files up to `MAX_SNAPSHOT_BYTES` (64 MiB) in 256 KiB chunks so large compacted sessions project immediately without allocating one raw multi-megabyte string, while `buildInitialSnapshotPayload()` bounds projected responses to 24 MiB and attaches a SHA-256 `digest` (used by both `POST /api/tabs/history` and `POST /api/switch-session` with `includeSnapshot: true`).
  - `GET /api/messages?snapshotDigest=<64-hex>` compares the authoritative live `get_messages` digest and returns `{ unchanged: true, totalCount, digest }` when identical, avoiding redundant multi-megabyte JSON transfers, parses, and DOM rebuilds on cold-open reconciliation while preserving full replacement on any divergence.
  - `getMessagesResponse()` maintains a bounded 8-tab LRU cache for clean idle tabs, invalidated on any non-readonly RPC event, state mismatch, POST command, reload/restart, supervisor discontinuity, or tab close/detach, and stat-validated (outside a 25 ms racy window) before serving shallow-cloned responses.
  - `SupervisorHost` and direct `PiRpcProcess` suppress echoing resolved, successful read-only query responses (`get_messages`, `get_commands`, `get_available_commands`, `get_available_models`, `get_session_stats`, `get_fork_messages`, `get_last_assistant_text`) into the event ring buffer and browser SSE streams. Initial SSE `webui_supervisor_reconnected` frames carry `initial: true` so the client skips duplicate continuity/intercom refreshes right after an active tab load. Concurrent `get_commands` RPC calls per tab coalesce via `sendCoalescedGetCommands()`, and `rewriteArtifactsForTab()` takes a zero-clone fast path when no `toolResult` contains `pi.artifact/v1`.
  - `readPiSessionEntriesForIntercom()` replaces synchronous `SessionManager.open()` with an async stat-cached reader (256-entry LRU, 25 ms racy window) that fast-skips files lacking Intercom/supervisor markers and retains only Intercom-relevant entries in cache.
  - `scanSessionHistory()` uses 512 KiB read buffers, concurrency 16, early missing-folder exits right after line 1, and broadened `skippablePrefix` checks with a body-guard + single-pass `overrideKey` regex; `createSessionHistory()` persists scan metadata atomically (`0o600`) to `<agentDir>/webui/session-history-cache.v1.json`.
  - `public/app.js` renders off-tail non-user historical turns (> 40 items, outside exact-scroll reload restores) as lightweight `.transcript-deferred-shell` placeholders hydrated in batched `IntersectionObserver` callbacks (`overflow-anchor: none` + single anchor compensation, disconnected on tab cache/reset), defers off-tail `<details>` bodies (`.tool-output-details`, `.tool-raw-details`, `.thinking-disclosure`), defers off-tail syntax highlighting and long diffs, caches `toolResult` lookup per messages array via `WeakMap`, and orders tab switching (`renderTabs()` + `restoreActiveDraft()` before `restoreActiveTabTranscript()`) alongside `ResizeObserver`-cached sidebar/inspector resize controllers to eliminate forced synchronous layouts.
- **Client boot, rendering, and switching (`public/app.js`, `public/styles.css`, `public/syntax-highlight.mjs`, `public/service-worker.js`, `public/shell-actions.mjs`)**:
  - `refreshAll()` prioritizes `/api/state` and `/api/messages` ahead of supplemental metadata, defers non-critical startup widgets (`runDeferredStartupTasksOnce()`), deduplicates and caches `refreshWebuiVersion()`, `refreshNetworkStatus()`, and `refreshThemeCatalog()` for 30 s (with `{ force: true }` on mutations), and defers PWA service-worker registration by 1,500 ms after `load`.
  - `acceptOutputModeAcknowledgement()` skips `renderAllMessages({ forceRebuild: true })` when `compactOutputActive()` did not change.
  - `tabTranscriptDomCache` keeps up to 6 detached transcript `DocumentFragment`s across tab switches via `Range.extractContents()` and re-attaches them in `resetActiveTabUi()` before message-cache fallback.
  - `.chat` and `.message:not(.streaming)` set `contain: layout style` (intentionally avoiding `content-visibility: auto`, which caused severe snapshot/inspection stalls on 1,000-message transcripts in Chromium). `findStickyUserPromptTarget()` reads `chat.getBoundingClientRect()` once, checks the last user prompt first, and binary-searches older prompts when scrolled up.
  - `resizePromptInput()` caches composer width via `ResizeObserver` and takes a zero-layout-read fast path for short single-line ASCII input. `syntax-highlight.mjs` uses 128-entry `Uint8Array` char-class tables and chunked scanning for lossless tokenization. `service-worker.js` uses `Set` membership and skips `cache.put()` when an existing entry matches the response `ETag`.

Focused regression validation:

```bash
node tests/performance-caching-invalidation.test.mjs
```

## Project and Activity ownership

The app composes flat native modules around the existing HTTP/SSE contracts. Project controllers own file buffers and guarded requests (`project-file-viewer-controller.mjs`), Git tool cache and mutations (`project-git-tools-controller.mjs`), runner data and stdin drafts (`project-runners-controller.mjs`), and the canonical document viewer (`project-artifact-controller.mjs`). Targets capture tab ID, session lifetime and working directory before asynchronous work. Navigation never owns process shutdown.

Activity modules own queue presentation and mutation tokens, Agents overview/polling/cancellation selection, Intercom summaries/detail, Events history/filter/unread state, and provider usage refresh/render timers. The queue snapshot cache remains in the app; its controller reads and writes through callbacks. The todo view is a pure parser/renderer with expansion stored by the parent. Agent terminal projections and explicit cancellation remain separate owners.

Focused widget placement moves original nodes to their domain host. Hidden heavy widgets retain their nodes and state without full reconstruction; revealing a topic renders current data. Classic restoration rebuilds all applicable widgets at their original home. Lightweight runner output patches may update retained nodes while hidden. Provider visibility suppresses DOM ticks without changing refresh ownership.

Actual-app scenarios in `activity-owner-integration.spec.mjs`, `focused-project-activity.spec.mjs`, and the Project integration specs cover canonical navigation, dirty buffers, original request identities, queue mutations, runner continuity and explicit agent cancellation. Controller fixtures cover stale completions, conflict snapshots, disposal and locks. Source-shape tests follow extracted owners rather than retaining duplicate implementations in the app.

## Intercom conversation projection and viewer

`GET /api/intercom/conversations?tab=<tab-id>` projects bounded summaries from `SessionManager.getBranch()` for the selected server-owned session. Adding `conversation=<opaque-id>` returns one sanitized detail. Browser values never select a session path. The pure projector in `lib/intercom-conversations.mjs` accepts only structured generic Intercom records and matched native supervisor request/reply records, deduplicates protocol identities, excludes synthetic relays and attachments, and applies conversation/message/text/response bounds before serialization.

`lib/intercom-transcript-filter.mjs` is the separate normal-transcript boundary. Before HTTP delta slicing, it removes structured `intercom_message` records, generic `intercom` tool-call parts, and results paired by explicit call ID or tool name. It copies only changed mixed assistant records and preserves unrelated meaningful content without mutating the RPC response. Live stream and execution guards in `public/app.js` prevent an Intercom card or event-log line from flashing before the filtered authoritative refresh; unrelated supervisor and tool activity keeps the existing path. The conversation endpoint still reads raw active-branch records independently.

`public/activity-intercom-controller.mjs` owns in-memory per-tab summaries and the single detail selection. Summary requests use captured tab generation and session lifetime; detail requests add a separate serial plus a five-second open-dialog refresh. Activity Conversations and the composer tags open the same native dialog. Switching tabs or closing the native dialog invalidates pending detail responses and cancels its timer. The renderer rebuilds message bubbles only from normalized `direction`, participant name/ID, text, and timestamp fields, assigning text with safe DOM APIs. It never renders server records wholesale. The footer tag group uses a reversed inline strip capped at 50 percent of the desktop prompt row, so the newest conversation starts at the right edge and older tags extend toward the middle. Direct tags are capped at 13rem. A `ResizeObserver` measures complete tag widths and reserves space for `+X`; tags that do not fit move into a bounded popup above the composer. Narrow layouts give the strip the full row and keep 44-pixel targets in the popup. Escape, outside clicks, and focus changes close the popup. Each reused direct or popup button stores a compact label/count signature, so unchanged tags retain their children instead of retriggering the polite live region.

### Tagged local-model thinking

Some OpenAI-compatible local models stream reasoning inside an outer `<think>…</think>` text region instead of emitting native thinking events. The browser parser treats balanced inner `<think>…</think>` examples as nested delimiters, so a literal tag pair in the reasoning cannot prematurely terminate the outer block and leak the remainder into final output. While the outer close has not arrived, streaming remains in the incomplete-thinking state.

`tests/thinking-format-parser.test.mjs` executes the browser helpers against completed, streaming, nested-literal, consecutive-block, and channel-style fixtures.

Focused contributor validation:

```bash
node tests/thinking-format-parser.test.mjs
node tests/intercom-transcript-filter.test.mjs
node tests/intercom-main-transcript-suppression-static.test.mjs
node tests/intercom-tag-layout-static.test.mjs
node tests/intercom-conversations.test.mjs
node tests/intercom-conversations-http.test.mjs
node tests/intercom-conversation-viewer-static.test.mjs
node --check public/app.js
npx playwright test --project=chromium tests/browser/intercom-conversation-viewer.spec.mjs
```

The static viewer test covers singleton DOM/ARIA wiring, one-tag-per-ID rendering, endpoint scoping, summary/detail stale-response guards, open-dialog polling cleanup, safe text assignment, responsive reachability, asset revisions, and user/developer documentation. The Chromium flow exercises dialog focus restoration, safe peer/local bubbles, open-dialog refresh, Escape, and narrow composer-disclosure reachability against a persisted fixture session.

## Reviewer launch-slot admission

`webui-rpc-helper.mjs` owns the runtime boundary around the pure policy in `lib/subagent-launch-policy.mjs`. On `session_start` and session-tree replacement it reads one effective project-scope launch-slot snapshot, computes `subagentLaunchSlotRevision(...)` from the same settings value, increments a helper generation, and clears prior permits. Read failure clears the roles, revision, guidance, and permits instead of retaining stale authorization. Saves do not mutate the loaded snapshot.

The helper registers `approve_subagent_model_deviation` with a closed TypeBox object: literal role `reviewer`, one-based occurrence 1–8, requested model up to 280 characters, and reason up to 500 characters. The execute path trims the requested model and reason, rejects blanks, and requires an exact `true` result from interactive `ctx.ui.confirm`; missing UI or rejection fails closed. Its process-local permit record also contains a random ID, snapshot revision, helper generation, creation time, and two-minute expiry. At most eight unused permits are retained; reasons are not appended to session custom state or returned in permit details.

The `tool_call` hook prunes expired or stale-generation permits before every `subagent` and `subagent_gate` preflight, then supplies only bounded descriptors to `applySubagentLaunchSlotDefaults`. After snapshot-read failure, reviewer-bearing structured launches and every opaque `workflowScript` fail closed until a later session reload succeeds; non-reviewer direct launches retain their prior behavior. A non-empty `report.blocked` returns `{ block: true, reason }` before execution and leaves every directly matched permit intact, so a partially permitted multi-child request cannot consume authorization when another child blocks the whole request. When the entire direct request is admitted, only `consumedDeviationIds` are removed. Direct admission spends those permits even if downstream execution fails.

If the pure policy creates a workflow wrapper, every active descriptor, including its bounded `expiresAt`, is embedded and leased by removal from helper memory immediately. Leasing spends the permit even if the workflow never consumes it or later fails. The generated adapter rechecks expiry at use time, enforces occurrence/model matching and one-use consumption, and isolates supplied workflow source in a separately constructed async function whose only wrapper-provided value is the guarded `runs` adapter. Wrapper ownership is tracked outside model-controlled source rather than by trusting a marker comment. Cloned occurrence and permit state commits only after the original `runs.run` or `runs.all` returns without a synchronous validation error; later asynchronous/downstream failure does not restore it.

This layer does not rewrite explicit reviewer mismatches. Omitted defaults and explicit non-reviewer behavior continue through the pure policy. `runs.all` receives transactional preflight in the generated adapter, while separate sequential `runs.run` calls cannot roll back a child that started before a later mismatch.

Focused contributor validation:

```bash
node tests/subagents-helper.test.mjs
node --check webui-rpc-helper.mjs
git diff --check -- README.md TECHNICAL.md DEVELOPMENT.md
```

## Unified subagent observability

The server emits browser overview version 2 with `groups[]` (`tab` or `external`), each containing logical `runs[]` and canonical `agents[]`. Agent rows carry stable instance/run identity, launcher, provider, lifecycle status, capabilities, and an opaque output reference. Compatibility fields (`tabs`, `totalRuns`, `totalAgents`, `runningRuns`, `runningAgents`, and `totalGates`) remain during the v1 skew window. The browser prefers v2 groups and normalizes v1 tabs as a fallback.

Canonical lifecycle values are `queued`, `running`, `stale`, `lost`, `done`, `failed`, and `cancelled`. Launchers are `sdk`, `pi-rpc`, `pi-json`, `pi-print`, `interactive`, `tmux`, `pi-subagents`, `schedule`, `gate`, `workflow`, and `custom`. Counts use parent-scoped canonical instance IDs; groups, runs, workflow containers, and gate references are count-neutral. The browser recognizes the model-less `pi-subagents` `workflow` controller as a container projection, renders it with native `details`/`summary` disclosure semantics, and derives displayed counts from its child agents. Exact parent session identity maps an observation to a WebUI tab; all other valid instances are grouped as `external`.

Before accepting requests, the HTTP server snapshots inactive registry identities and filters the first canonical and v1 helper snapshots for each restored tab. Rows already stale, lost, or terminal in those startup snapshots stay suppressed; a later active transition releases that identity, and newly observed terminal rows remain available for same-generation inspection. This prevents restart replay from rematerializing old terminal views without deleting producer registry records or changing normal inspection and dismissal behavior.

The browser opens both overlay and view-only terminal modes through `GET /api/subagents/output?group=<group-id>&run=<run-id>&agent=<instance-id>`. Helper, session JSONL, structured event, plain-log, and metadata-only output dispatch stays server-owned. Mutations use the canonical group/run/agent selection and are checked against owner capabilities; no browser value is interpreted as a host path. Provider snapshots use the process-local `firstpick:webui-agent-runs:v1` event. SDK extensions may use `trackPiAgentSessionEventBus`, which owns only observation (not the session), emits complete canonical snapshots, heartbeats while running, and exposes bounded observation errors. In v1, a producer removal ID is producer-wide: it removes that instance ID across every parent scope owned by that producer. Cross-process records live in the scope-bound private registry. See `lib/agent-run-protocol.mjs`, `lib/agent-run-registry.mjs`, `lib/agent-run-adapters.mjs`, `webui-rpc-helper.mjs`, and the subagent aggregation/output handlers in `bin/pi-webui.mjs`.

Focused contributor validation:

```bash
node --check public/app.js
node tests/subagent-workflow-section-static.test.mjs
node tests/subagent-observability-static.test.mjs
node tests/mobile-static.test.mjs
node tests/agent-run-protocol.test.mjs
node tests/agent-run-registry.test.mjs
node tests/agent-run-adapters.test.mjs
node tests/agent-run-launcher.test.mjs
node tests/subagents-helper.test.mjs
node tests/subagent-reliability-integration.test.mjs
node tests/http-endpoints-harness.test.mjs
npx playwright test --project=chromium tests/browser/subagent-observability.spec.mjs
```

## Git footer advanced model picker

The footer picker keeps presentation state browser-local under `pi-webui-footer-scoped-model-layout-v1`; only normalized `flat` and `advanced` values are accepted. Storage events adopt the value across same-origin tabs without a settings write. The context-menu checkbox names the destination layout: **Toggle advanced** in flat mode and **Toggle Simple** in advanced mode. Advanced rendering groups `orderedFooterScopedModels()` by provider, sorts only the provider groups, and retains the existing order inside every group. Provider containers are labelled ARIA groups, and option buttons carry stable provider/model indices for clamped directional focus movement.

Advanced options use a roving tab stop. Arrow, `Home`, and `End` keys move focus only; `Enter` and `Space` call the existing model-selection path, while `Escape` closes and restores the footer trigger. Pointer drag and `Alt+ArrowUp` / `Alt+ArrowDown` listeners remain in the flat branch only. The desktop picker uses intrinsic provider-column width, temporarily escapes the chat-panel clip, and raises the workspace stacking context above side panels. Keyboard help uses inline-size containment so it wraps to the picker width without its full sentence widening the popup. Its width is capped to a viewport gutter and the provider row becomes internally scrollable at that cap. Narrow-screen groups stack vertically, so neither layout creates page-level horizontal overflow.

Focused validation:

```bash
node tests/git-footer-context-menu-static.test.mjs
node --check public/app.js
npx playwright test tests/browser/footer-model-advanced-layout.spec.mjs --project=chromium
```

The static contract covers Model-only menu visibility, normalized persistence and storage adoption, grouping, semantics, keyboard behavior, flat reorder isolation, bounded side-panel overlay stacking, and responsive CSS hooks. The Chromium fixtures cover toggle synchronization/reload, group and model order, directional focus, model application, `Escape` focus restoration, flat `Alt+Arrow` and pointer selection, narrow-viewport overflow, intrinsic sizing with one, three, and six providers, and a ten-provider case that verifies viewport capping, side-panel overlap, paint order, and horizontal scrolling.

## Control Deck side-panel architecture

The durable interface envelope is schema version 3 and the private Web UI settings envelope is version 8. `layout.sidePanel` contains `placement`, atomic `sectionLayout` (`order` plus `leftSectionIds`), `collapsedSectionIds`, `hiddenSectionIds`, side-specific `collapsedPanels`, and side-specific `panelWidths`. Validation rejects unknown patch fields, duplicate section IDs, left IDs absent from the global order, invalid placements, and widths outside 320–4096 pixels. Version-1 reads migrate to right placement, no left assignments, right-only legacy collapse/width, and preserve every unrelated layout field; stale version-1 writes are rejected. Version-2 reads migrate to version 3 by adding the default `controlVisibility` field (`hiddenIds: null`) while preserving every existing layout field.

`public/index.html` owns one left shell, one central workspace wrapper, and one right shell. Each `[data-side-panel-section]` remains a singleton. `reconcileControlDeckHosts()` is the only desktop/combined owner: it derives Right/Left/Both/overlay presentation, moves canonical sections without cloning, rehosts singleton version/Edit/Open Issue chrome, and leaves latent side assignments unchanged. Sidebar tab placement remains orthogonal: Right puts the terminal rail before the chat and the Control Deck after it, Left reverses those sides, and Both retains both Control Deck shells with the terminal rail after the chat. The central `.workspace-column` independently composes chat, split terminal, and file viewer. Mobile Experience v2 may temporarily project canonical section content only while the combined Control Deck is closed; opening the canonical overlay unmounts that projection first.

The browser structural cache is `pi-webui-control-deck-layout-v2`. Updates are read-modify-write by named subfield. Storage events and server snapshots adopt only clean siblings; active section drag fences `sectionLayout`, active panel resize fences `panelWidths`, and dirty siblings remain local. New pending records use the v4 prefix and immutable record version 4. Startup also reads old v3 records and translates `sectionOrder`, `collapsedSectionIds`, `hiddenSectionIds`, and `collapsed`; the old key remains until the translated mutation is acknowledged. Revision-guarded PUTs retry one conflict. A right-width patch includes both v2 `panelWidths.right` and legacy `sidePanelWidth` in the same locked request; left width never writes the legacy mirror.

Control-visibility setup has no second registry or persistence path. Its five fieldsets and 24 native checkboxes are generated from `CONTROL_VISIBILITY_GROUP_LABELS` and `CONTROL_VISIBILITY_CATALOG`; Send remains absent from that catalog. Checkbox changes call `setControlVisibilityHidden` immediately. Setup quick actions call the existing show-all (`hiddenIds: []`) and reset (`hiddenIds: null`) paths, and every `applyControlVisibility` refreshes an open dialog so local writes, acknowledgements, snapshots, and storage events stay synchronized. Visibility application changes only `.webui-user-hidden`, leaving capability-owned `hidden` state authoritative. Dialog close restores a surviving opener or falls back to the prompt when the opener was hidden.

### Control Deck validation map

- `tests/control-deck-side-panels-static.test.mjs`: singleton DOM/ARIA, host reconciler, workspace/rail geometry, journal and field-aware cache contracts.
- `tests/side-panel-section-reorder-static.test.mjs`, `tests/side-panel-resize-static.test.mjs`, and `tests/persistent-ui-layout-static.test.mjs`: movement, workspace-facing resize handles, independent left/right width and collapse, pending, and reconciliation behavior.
- `tests/browser/control-deck-side-panels.spec.mjs`: placement matrix, right/left/both Control Deck resizing, Sidebar rail swapping and resizing, cross-side keyboard movement, independent collapse/width persistence, overlay, singleton ARIA, and reload.
- `tests/browser/persistent-ui-layout.spec.mjs`: schema-v3 server ownership, stale reads, failed writes, conflicts, cache clearing, and restart.
- `tests/control-visibility-static.test.mjs` and `tests/browser/control-visibility.spec.mjs`: stable visibility catalog, generated setup markup and grouping, both **Open setup** paths, immediate checkbox persistence and reload, dialog synchronization, Send exclusion, capability-gating composition, quick-action `[]`/`null` semantics, focus fallback, narrow-viewport scrolling, grouped/direct context menus, keyboard recovery, tag categories, and composer reflow.

Run focused validation with `node --check public/app.js`, the static tests above, and `npx playwright test --project=chromium tests/browser/control-deck-side-panels.spec.mjs tests/browser/persistent-ui-layout.spec.mjs tests/browser/control-visibility.spec.mjs`. Run `npm run check` and `npm test` before integration acceptance.

The native update API has two single-target planning requests, `{ "targets": ["pi"] }` and `{ "targets": ["webui"] }`. `POST /api/update/plan` returns an immutable plan with `transactionId`, `digest`, `requested`, `active`, `pathPi`, `context`, `targets`, `refusals` and `warning`. `pathPi` records the independently proven PATH driver's version, package root, executable and CLI, or eligibility/guidance when unproven. Each target carries `id`, `installedRoot`, `effectRoot`, `beforeVersion`, and an absolute `command` with argument array. `POST /api/update/apply` accepts only `{ transactionId, planDigest }` and returns `202` with a running job ID. It revalidates the bound context before launch. No release version or command originates in the browser. `GET /api/update/transactions/<id>` returns phase, bounded per-command receipts, verified targets, outcome and error; a missing completion receipt cannot establish success. A shared private state root fences affected work across server processes. The detached runner writes per-command receipts after native child close, and finalization selectively restarts only verified healthy changed active components after idle. Neither process exit alone nor an exit code alone certifies a healthy installation.
The authenticated `GET /api/interface-preferences` response includes normalized `preferences`, versioned `layout`, and an opaque `layoutRevision`. `PUT /api/interface-preferences` remains compatible with width-only `{ "sidePanelWidth": 612 }` writes. Layout patches require the latest revision in `expectedLayoutRevision`, merge only named fields, and are limited to 32 KiB; stale revisions return `409`, unsupported media types `415`, oversized bodies `413`, and invalid or unknown fields `400`. Schema v3 adds `controlVisibility.hiddenIds`: `null` means package defaults, `[]` means explicit show-all, and a bounded sorted string list stores hidden stable catalog IDs while retaining unknown future IDs. The browser applies those IDs through a preference-only CSS class and never mutates capability-owned `hidden` state. The `terminalTabs` layout record owns tab placement, custom groups, and the bounded desktop `sidebarWidth`; the client journals those subfields independently so resizing cannot overwrite concurrent group or placement changes. Browser local storage remains a non-destructive compatibility cache. Semantic file moves, prompt attachments, and follow-up queue mutations are not stored in the interface-layout envelope.
Pi Web UI normally runs Pi RPC tabs under a narrow detached supervisor. Restarting only the HTTP Web UI—through `/webui-start` on the same URL, **Restart**, `POST /api/restart`, or a restart-safe service-manager `SIGTERM`—preserves each managed Pi PID, tab identity, cwd, session file, running state, and active model turn. Output produced while the HTTP server is absent is replayed in supervisor order. The browser rejects duplicate or older replay records; if the bounded live buffer has a gap, it refreshes tabs, state, and the durable transcript from Pi and warns that buffered live output may be incomplete.
- Use `/webui-status detailed`, `GET /api/health`, or `GET /api/webui-status?detailed=1` for diagnostics. Public supervisor diagnostics are limited to enabled/attached state and managed-tab count; private credentials and paths are intentionally omitted. A browser warning about incomplete buffered output means authoritative tabs/state/messages were requested, not that missing live deltas were reconstructed.
- Use the side-panel **Stop** action or localhost-only `POST /api/shutdown` for an explicit full stop. Explicit tab close terminates only that managed Pi child; explicit shutdown and `SIGINT` terminate the scope's managed Pi children. Do not use restart/update when the intent is to terminate active work.
- Normal authenticated shutdown removes the private scope state. Do not manually delete runtime files, sockets, pipes, journals, or PID records while managed tabs may be live. For cleanup, explicitly shut down first, verify the Web UI/scope has no managed tabs, and let normal startup clean stale empty state; removing private state for a live supervisor destroys the safe attachment path and can risk duplicate processes.
- To opt out or roll back, first perform explicit shutdown and verify no managed tabs remain. Then set `PI_WEBUI_RPC_SUPERVISOR=0` and restart, or install the previous Web UI package before restarting. Never disable, downgrade, change the continuity port, or remove private runtime state while a supervisor still owns live tabs. Re-enable by removing the opt-out and starting normally; continuity begins for newly supervised Pi tabs.
Compact mode keeps live output lightweight, coalesces sustained live DOM/scroll flushes to at most once every 100 ms, preserves Markdown formatting for live and reconciled thinking, and displays only the current transient tool status as a compact labeled row with a state pill; each new tool or assistant delta replaces that status instead of retaining a tool-call history. Final reconciliation keeps visible thinking formatted and renders the final assistant response as Markdown while omitting intermediate tool calls, results, diffs, images, and raw details. The existing final `/api/messages` transcript remains authoritative. Compact mode does not change Pi generation, prompts, tools, models, providers, inference, stored transcript semantics, or the normal renderer.
- `PI_VOICE_STT_URL` enables a local STT endpoint for `POST /api/stt/transcribe`; Web UI forwards audio as multipart form data.
- `PI_VOICE_TTS_URL` enables a local TTS endpoint for `POST /api/tts/speech`; Web UI forwards `{ text, voice, format }` JSON.
- `PI_VOICE_STT_PROVIDER=groq|openai` selects hosted STT when no request provider is supplied; set `GROQ_API_KEY` or `OPENAI_API_KEY` server-side.
- `PI_VOICE_TTS_PROVIDER=openai` selects hosted OpenAI TTS when no request provider is supplied; set `OPENAI_API_KEY` server-side.
- `PI_VOICE_GROQ_STT_MODEL`, `PI_VOICE_OPENAI_STT_MODEL`, `PI_VOICE_OPENAI_TTS_MODEL`, `PI_VOICE_OPENAI_TTS_VOICE`, `PI_VOICE_OPENAI_TTS_FORMAT`, `PI_VOICE_TTS_VOICE`, and `PI_VOICE_TTS_FORMAT` tune fallback models/voices/formats.
- `PI_VOICE_PROVIDER_TIMEOUT_MS` controls outbound fallback-provider timeout. API keys are never sent from the browser; remote/LAN raw-audio STT uploads must include explicit per-request microphone-streaming consent.
- Default `pi-webui` and `/webui-start` startup: without explicit `--cwd`, managed tabs, or restore descriptors, the server starts with zero tabs and no Pi child. The browser shows an empty No Project conversation. Its first nonempty submission creates an owned No Project tab before dispatching the captured input. Explicit project startup and session restoration retain precedence.
- Multi-tab Pi sessions with isolated processes, working directories, prompt drafts, activity state, per-tab settings, and a workspace dashboard for common actions.
- The Subagents side panel includes a separate **Agent models** editor above the live monitor. It stores WebUI-owned launch slots for the eight builtin roles (`context-builder`, `delegate`, `oracle`, `planner`, `researcher`, `reviewer`, `scout`, and `worker`): every role keeps a non-removable base slot, while added same-role slots copy a model/thinking draft but retain independent stable IDs. Choose **User default** or **This project**; projects inherit user defaults until saved, and **Use user defaults** removes a project override. Select `Default / inherit` to inherit both values, or an active-tab provider-qualified model and its supported thinking levels. Saves are revision-checked and localhost-only; the helper loads one immutable assignment snapshot after **Reload active tab**, never changes running children, and uses a `tool_call` hook to fill omitted model fields on `subagent` and `subagent_gate` launches. Explicit non-reviewer models remain unchanged; explicit reviewer mismatches block unless a matching bounded deviation permit is admitted. `workflowScript` receives an idempotent local `runs` adapter that applies role defaults and reviewer admission to `runs.run` and `runs.all` child params at execution time without parsing call sites. The configuration form has independent load/draft/error state, so its controls are not reset by live subagent monitoring.
- Tracked subagent output can open in the existing non-blocking overlay/widget or in a dedicated **Subagent** terminal tab, selected from the Subagents side-panel section and saved in the browser. The side-panel monitor keeps each status dot, agent type, provider/model, thinking effort, and run action on one compact line; a model-less `pi-subagents` workflow controller becomes a collapsible run header with its child-agent rows nested beneath it and excluded from agent counts. Run IDs, source/mode, elapsed state, and current-tool details live in the selected output view instead of being duplicated inline. Subagent tabs are view-only, reuse the bounded live transcript at the normal full terminal width, show the pulsing **Agent is running:** card with current child activity, and close without stopping or interrupting the child run; use the parent terminal for interaction. Dedicated **Subagent** terminal tabs show exactly six telemetry cards: PI, measured token speed, context, model, effort, and input/output tokens from a bounded recent session scan; unavailable or legacy evidence remains `—` or `unknown` rather than an estimate. The package also registers a generic `subagent_gate` tool that launches task slots through pi-subagents RPC v1, enforces a required success quorum, and performs bounded reason-aware retries only when declared safe; the side panel retains gate quorum, attempt, provider, and failure-class history after children finish.
- Subagent payload v1 normalization preserves only the public recovery contract: `source: "recovered"`, boolean `provisional`/`controllable`, and fleet `version`/`totalActive`/`omitted` aggregates. Raw fleet entries, prompts, and paths are not copied to the HTTP overview. Canonical v2 gives a recovered provisional row an opaque helper-owned, read-only output handle so the browser can open its bounded metadata view; the response explicitly marks detailed output unavailable until a run locator is observed. Cancel, dismiss, clear-finished selection, and retained terminal materialization remain blocked. Legacy v1 fallback rows remain status-only. Browser overview refreshes use one shared in-flight promise plus a queued bit; any refresh request received during a request guarantees a trailing fetch before the promise settles, including timer, visibility-resume, cancel, and dismiss callers. `tests/subagents-helper.test.mjs` and `tests/subagent-reliability-integration.test.mjs` cover recovery privacy, read-only openability, interaction gating, static rendering contracts, and overlapping-refresh state.
- Unified command palette (`Ctrl/Cmd+K`) for commands, tabs, models, sessions, settings, app controls, and frequent Web UI actions.
- Automatic tab naming from the first prompt, with `--name <name>` still available for an explicit initial tab name.
- Opt-in branch-aware session titles and Markdown summaries through `/summary` and `/summary-setup`, with a dedicated background model, private persistent setup, silent post-settlement updates, explicit-name protection, optional latest-only context injection, and a non-blocking Web UI overlay.
- Streaming chat transcript with Markdown, syntax-highlighted fenced code blocks, copy buttons for fenced code blocks, rendered Mermaid diagrams from fenced `mermaid`/`mmd` code blocks, thinking output, tool/bash cards, queue and compaction events, edit-and-retry from user prompts, transcript search, copy buttons, and guarded abort controls that require holding Esc or the Abort button for 3 seconds. An accepted RPC prompt releases browser routing ownership immediately; canonical Pi streaming state then owns the running indicator. This lets background extension commands such as `/release-npm` settle without a stale agent card, and a successful abort releases the same routing ownership before state reconciliation.
- Prompt composer with bounded automatic height growth and native vertical overflow scrolling, uploads, drag/drop/paste, inline image support, generated text attachments for long input or clipboard text, editable text attachments, slash-command autocomplete, and `@` file/path references with live suggestions.
- Leading `!` and `!!` user-bash commands from the composer, serialized per tab; `!` keeps output in the next model context and `!!` excludes it. When the optional `@firstpick/pi-extension-bang-command-autocomplete` companion is loaded, the browser composer also suggests `!`/`!!` shell commands through `GET /api/bang-suggestions?tab=<tabId>&query=<command>`. When the optional `@firstpick/pi-extension-fish-user-bash` companion is loaded, Web UI user-bash execution emits the Pi `user_bash` event so the companion can provide the selected shell backend.
- Optional Natural Conversation Mode shell for the standalone `@firstpick/pi-package-natural-conversation` package: when `/talk` (or `/voice`/`/conversation`) is loaded in the active Pi tab, Web UI shows per-tab Start/End controls, a read-only voice-mode chip, and backend guards that keep thinking `off` while blocking unsafe Web UI actions.
- Browser voice loop for Natural Conversation Mode (`public/voice-conversation.mjs`): while the mode is active in a tab, the browser's Web Speech APIs listen for speech, send final transcripts as normal prompts, and speak Pi's final answers. The microphone pauses while answers are spoken (echo prevention), speech during final-output streaming becomes a steering interruption, speech during tool execution is queued until the tool phase ends, and silence after a spoken question sends a single structured silence event. Remote (non-localhost) sessions keep the microphone off until the per-tab `Allow remote microphone streaming` consent is granted; only text transcripts ever reach the Pi host on the browser-default path. Opt-in server-side fallback routes are available for local/Groq/OpenAI STT and local/OpenAI TTS when configured with server-side env vars; remote/LAN raw-audio STT fallback uploads require explicit per-request consent.
- Browser-native Pi dialogs for `/model`, `/settings`, `/summary-setup`, `/safety-guard-setup`, `/git-workflow-setup`, `/theme`, `/fork`, `/clone`, `/name`, `/resume`, `/tree`, `/login`, `/logout`, `/scoped-models`, `/tools`, and `/skills`, plus an on-demand `/summary` Markdown overlay and native-command adapter output for `/copy`, `/session`, `/new`, `/compact`, `/reload`, and `/export`. Safety Guard Setup includes the opt-in auto-review toggle and active-tab authenticated model/supported-thinking selectors; auto-review remains off by default, and enabled saves reject unavailable selections.
- Browser-native tool and skill selectors backed by the hidden Web UI RPC helper, with explicit **Session only**, **Global default**, and exact **Model default** scopes. Session choices persist on the current branch and take precedence; global defaults are inherited by future sessions without rewriting existing branches. Disabled skills are removed from the system prompt, and tracked `SKILL.md` files can be opened/edited from skill tags. Responsive fitting keeps visible and hidden tag sets disjoint; the `+X` disclosure renders the hidden set in an upward, bounded popup and preserves selection, outside-dismissal, `Escape`, and focus-return behavior.
- Session resume into a newly created terminal tab, metadata rename, and localhost-only safe delete with active/open-tab/session-directory guards.
- Model, thinking, session, workspace, theme, optional-feature, Codex usage, optional Remote WebUI, update/restart/stop, event, notification, thinking-visibility, terminal-tab-layout, and custom-background controls in collapsible side-panel sections.
- A side-panel **Git** section mirrors the repositories represented by every open terminal tab/group. Repository cards are shown directly—without session-name parent disclosures—and always use the Git-root or cwd basename as their title. One repository can be expanded at a time. First/stale expansion refreshes local status after a five-minute cache window, while live filesystem updates use a debounced server watcher and SSE invalidation to refresh visible repositories without periodic Git polling or an automatic network `git fetch`. Its compact Changes tree groups conflicted, staged, modified, and untracked paths with additions/deletions; right-click a repository, folder, or file (or press Shift+F10/the Context Menu key) for View Diff, refresh, stage/unstage, and confirmed discard/delete actions. History lists the latest 30 commits and opens bounded read-only commit diffs.
- Persistent context-window meter with manual compact and auto-compaction controls near the composer; side-panel thinking changes made while a tab is busy are queued for the next prompt.
- Side-panel theme picker backed by optional `@firstpick/pi-themes-bundle` themes plus Pi-native project/global custom themes. **Customize…** provides all 51 required color tokens, variables, optional `thinkingMax`/export colors, synchronized advanced JSON, valid-only live preview, scope badges, and explicit target-bound overwrite confirmation.
- Per-tab cwd changes, a clickable footer cwd picker, direct path entry including rooted Windows drive paths, directory creation/search in the picker, saved path fast picks, server-persisted fast picks, and restart-safe restoration of open tabs. On Windows, Parent from a drive root returns a server-owned virtual **This PC** response with an empty cwd and `selectable: false`; the browser keeps drive navigation, filtering, and direct entry available while gating selection, creation, and pinning. When the optional stats and git-footer companions are loaded, clicking the footer **PI** token metric dispatches `/calibrate` in the background and refreshes the metric after the isolated calibration sample is recorded.
- Detected app runner dropdown for the active tab cwd, including Cargo, Bun, npm/npx/pnpm, Python/uv, Go/Golang, Zig, C/C++, Docker Compose, root/dev/scripts shell scripts, and other common project runners with live output pinned at the top of the terminal. Stream chunks pass through a terminal-line reducer: LF/CRLF commit scrollback, bare CR replaces the current live line, backspace edits that line, and ANSI sequences remain intact for the browser's safe SGR renderer. This is line-oriented terminal behavior rather than a full VT100 cursor grid. Running app runners expose line-oriented stdin in the widget for interactive scripts. Projects can add browseable custom runners in `.pi-webui-runners.json` with a command (default `./`) plus a relative path to the file to run. The same dialog also configures project discovery paths: project-relative directories that are scanned one level deep (no subdirectories) for `.sh`, `.bash`, `.zsh`, `.fish`, and `.py` files plus extensionless files with a bash/sh, zsh, fish, or Python shebang. Python candidates use `uv run` and/or the available `python3`/`python` interpreter. Discovered scripts extend the built-in root, `dev/`, `scripts/`, and `dev/scripts/` detection and run from the resolved project root.
- Extension-launched Guided Git workflow for existing repos and new repos with persistent model/reasoning preferences, review-first staging, an optional manual staged repository-review gate from `aur-review`, generated or typed commit messages, explicit push/PR confirmation, and optional PR worktrees. `/git-guided-workflow` emits a transient tab-scoped activation request that the browser validates and consumes before generic status rendering; the browser requires the extension-owned native generation commands and has no prompt-only launch fallback. The HTTP server authoritatively rejects the exact command admission while the tab is streaming, compacting, has pending messages, or already has a pending Guided Git launch, bypassing generic compaction queueing. A browser-generated UUID is stored in one short-lived server record and added only to the trusted live event envelope; the canonical four-field extension payload remains unchanged, and only the browser holding the matching one-shot permit can consume the event. When the review extension is loaded/enabled, both `git add .` and accepting the current staged set send `/aur-review start --scope staged --origin guided-git` to the same tab. Only its matching approval advances to message generation. The browser and server recheck the approved domain-separated staged-content hash before message generation, commit, and PR-worktree transfer; drift, missing hashes, or hash-check errors return to Stage and require a new review. A decline returns to staging and rejects an unchanged declined staged hash until corrected content is restaged. Guided Git never stages, commits, or pushes remediation automatically. The extension remains the decision authority; direct API callers are not granted an approval by this browser workflow.
- Browser support for Pi extension UI prompts, widgets, status updates, `/btw` side-question output widgets with optional context transfer/live steering, browser notifications when a tab needs an extension UI response, and an optional side-panel toggle for agent-done notifications.
- Localhost-only update choices for Pi, WebUI, or Pi and extensions plus WebUI. Installation detection selects fixed commands; preview tokens bind confirmation to server-held commands. Results report command exits and request a manual restart.
- Feedback reactions (`👍`, `👎`, `?`) on final assistant output plus tool/bash action cards are tab-scoped drafts. Only the tray dispatches a batch. While running, one `POST /api/steer` or `POST /api/follow-up` carries the ordered excerpts to the captured tab. Only idle submissions use the LEARNING endpoint. Keep the delivery modes separate when run state changes during a click.
- `public/assistant-citations.mjs` presents inline quote chips while keeping the original prompt field as the draft and routing source. Each inline reference points to an entry in the prompt's `assistant_citations` section. The entry stores the selected text, comment, message index and text offsets. Whole replies set `reply: true` and use the final Markdown from Copy for source matching. Selected passages use rendered text offsets.
- `POST /api/fork` accepts either `entryId` for a user prompt (exclusive) or `afterAssistant: { sessionId, timestamp }` for a completed answer (inclusive). Pi omits entry IDs from the transcript. Check the session and require a unique matching answer on the active branch before writing the new session. `tests/browser/feedback-cite.spec.mjs` checks the fork file, draft ownership and live transcript settlement using the disposable Pi fixture.
- Mobile-friendly layout, PWA install support where the browser allows it, backend-offline recovery, and a dedicated server-restart overlay for ordinary server restart. Package updates show progress and command results for the lifetime of the server process.
Web UI keeps a packaged parity matrix at `lib/WEBUI_TUI_NATIVE_PARITY.json` and exposes it at `GET /api/native-parity`.
Discovery-path rules: at most 24 paths and direct children only (no recursive walk). Shell discovery supports `.sh`, `.bash`, `.zsh`, `.fish`, and matching extensionless shebang files. Python discovery supports `.py` and extensionless Python-shebang files, exposing `uv run` and/or the available `python3`/`python` interpreter. Required interpreters must be installed locally; duplicates and built-in overlaps do not duplicate menu entries. Absolute, drive/UNC, `..`, null-byte, missing, non-directory, or symlinked-outside-the-project paths are rejected. Stale or invalid stored paths surface diagnostics in the dialog instead of being scanned. `POST /api/app-runner-config` accepts either `{ "runner": { ... } }` or `{ "searchPaths": [...] }` (not both in one request) and preserves the other field.

### Session rewind contract

**Edit & retry from here > This session** rewinds the open session in place. `lib/server/session-rewind.mjs` owns the guards and ordering, `lib/helper/session-rewind.mjs` runs inside the agent, and `lib/rewind-checkpoints.mjs` is the Git layer with no session or HTTP knowledge.

- `GET /api/session-rewind?entryId=<id>|timestamp=<ms>[&files=1]` returns `{ entryId, sessionId, leafId, session: { available, reason? }, files? }`. The transcript has no entry IDs, so the browser sends the message timestamp and the server requires one matching user entry on the active branch. Available `files` contain `{ checkpointId, token, checkpointAt, restored, deleted, kept, staged, folders, ignored }`. The lists are `{ count, paths }` with at most 200 paths, and `ignored` names the listed files that Git ignores by now. The dialog requests this in two steps because the file plan takes longer. The browser waits 30 s for the first and 75 s for the second, which is more than the server allows itself, so the server's own reason arrives.
- `GET /api/session-rewind/attachments?entryId=&sessionId=` returns `{ files: [{ name, mimeType, size, data }], missing, recoveredLines }`. The browser loads it before the rewind, so a failure leaves everything unchanged. Upload paths come from message text and are only read inside the upload root.
- `POST /api/session-rewind` accepts `{ entryId, sessionId, leafId, files: "keep" | "revert", checkpointId?, token? }` and returns `{ entryId, sessionId, durable, files }`. Stale identity, busy tabs and refused restores return 409. Reverting from a non-local request returns 403. An unconfirmed agent answer returns 502. `files.backupRef` is the short backup name. Success broadcasts `webui_session_rewound` to the tab's viewers.

The agent moves the leaf with `ctx.navigateTree(entryId, { summarize: false })`. That is an in-memory change, and a reopened session continues from the last entry in its file, so the helper appends a `webui-rewind` custom entry at the new position. The helper checks the session ID, leaf and idle state again and rejects expired requests. After a timeout, the server uses `session-rewind-status` and the active branch to settle the result.

`sessionRewindInProgress` rejects prompts and session commands except abort. `inPlaceReplacementInProgress` keeps out close, reload, folder changes, clone and new session. `handlePromptRequest` checks the flag again next to `markTabWorking`, with no await in between.

Two mechanisms keep other work out during a rewind:

- **Inside the server**, `lib/server/folder-reservations.mjs` tracks uses and holds by real path. Work that can change files or a session registers a use before its first await and ends it when it has settled: opening a thread, changing its folder, launching an app runner, removing a worktree, creating a folder, and every non-GET request that resolves a tab or draft folder. A rewind holds its tab, and also the worktree root when it reverts files, until the session move or the rollback has finished. A conflicting use and hold refuse each other with 409, whichever came first. Add a route to `FOLDER_NEUTRAL_ROUTES` only if it changes neither project files nor a session. `rpc.assertCommandAllowed` checks again after update admission, directly before a command is written to the agent, because timers and queues do not pass through a route.
- **Between processes**, `lib/worktree-lock.mjs` keeps one lock file at `<gitdir>/pi-webui-rewind/lock` across the whole snapshot, restore, session move and rollback. A checkpoint waits up to 6 minutes for it, which also holds back that session's prompt. A restore waits 10 seconds. The lock of a process that has ended is broken. If that cannot be proved, the lock stays and the error names the file.

Neither one reaches programs that do not take part, such as editors. The restore reduces that gap with the token, the session check directly before writing, verification, and a rollback that refuses to overwrite a foreign change.

File restore runs before the session move:

1. `before_agent_start` runs before the user message is stored. It appends a `webui-rewind-checkpoint` entry with either checkpoint metadata or an `unavailable` reason. Only the checkpoint directly before the user entry counts. Pi can store a `system` message between the two when prompt sections change, so `checkpointBefore` skips those and stops at every other conversation entry.
2. A checkpoint is a commit-free tree under `refs/worktree/pi-webui/rewind/<id>` with `worktree/`, `staged/`, an `ignored` path list and a `state` blob. `state` holds HEAD, the branch, and file and folder permissions, including markers for ACLs and hard links. The Git object store must have an owner-only directory in its resolved path before any snapshot or preview writes blobs. Snapshots store raw bytes and use separate private indexes. The staged snapshot is rejected if its tree cannot represent every index path, including intent-to-add entries.
3. The preview token binds the checkpoint, HEAD, branch, current files, permissions and staged state. Restore recomputes it, saves a backup, applies the plan and verifies the result. Affected directories whose permissions change stay owner-only until the contents are ready. Files receive their final permissions before they are renamed into place. If a file would replace a directory, the plan checks that it can recover the directory and its descendants. Metadata that cannot be reproduced refuses the plan before any project file changes. A failed step puts back only files that really changed.
4. If the agent definitely did not rewind, the server rolls the files back. If the result is unknown, it does not, because the session may already have moved.

Sessions record their open period per worktree in `<gitdir>/pi-webui-rewind/sessions/`. A checkpoint is refused when another session was open after it. Overlap with open tabs is checked separately with real paths. Never fall back to HEAD or a stash when a checkpoint is missing.

`pi-webui rewind-backup` (`lib/rewind-backup-cli.mjs`) restores a backup through the same plan, token, lock, backup and rollback. It requires that no recorded session is open in the worktree.

`session-rewind-agent.test.mjs` runs the server with a real Pi, a scripted loopback model and disposable worktrees. Set `PI_WEBUI_REWIND_AGENT=omp` to run the conversation case against an installed OMP. `rewind-checkpoints.test.mjs` covers the Git layer, the lock and the recovery command, `session-rewind-service.test.mjs` covers the reservations, and `tests/browser/ui-polish-session-actions.spec.mjs` covers the dialog, draft, attachments and tab ownership.

### Events session-tree target contract

`GET /api/session-tree` includes `data.eventTargets`, a minimal projection of persisted tool boundaries. Each record has exactly `toolCallId`, `toolName`, `startEntryId`, and `finishEntryId`. Assistant tool calls supply the start entry; matching tool-result messages supply the finish entry. Missing boundaries remain `null`, the first persisted duplicate wins, and no message text, arguments, results, or output enters this projection.

The browser keeps only the live call ID and lifecycle phase on an eligible event row, then resolves `eventTargets` again when **Tree…** is selected. Start selects `startEntryId`; finish/failure selects `finishEntryId || startEntryId`. The resolved ID must still occur in the current `data.nodes` list before confirmation. Accepted navigation sends `{ entryId, summarize: false }` to the tab-scoped `POST /api/tree-navigate`, applies returned tab metadata, emits `/tree` feedback, and performs the normal active-tab refresh. Intercom transport calls and general Web UI events never enter this action path. Event detail rendering reads only allowlisted string `path` fields for `read`, `write`, `edit`, `grep`, `find`, and `ls`; it does not stringify arguments or inspect result/output fields.

The same context menu exposes radio-style `Detailed` and `Compact` display choices for every event row. The browser stores the normalized value under `pi-webui-event-display-mode-v1`, defaults unknown values to `detailed`, and mirrors it to `#eventLog[data-display-mode]`. Compact CSS hides `.event-details`, tightens row spacing, and uses `data-event-tool-phase` for lifecycle accents. This preference does not change event payloads, the 120-row bound, click-to-jump behavior, or Tree eligibility.

The visible Events filter stores one normalized value under `pi-webui-event-filter-v1`: `all`, `errors`, `warnings`, `tools`, or `tree`. Each row retains only its normalized level plus the existing lifecycle phase and a derived Tree-availability boolean. Filtering toggles the row's `hidden` state in place, so the log's newest-first order, 120-row bound, jump target, notice/unread behavior, and session-tree contract remain unchanged. Storage events apply changes from other same-origin tabs without writing them back.

`addEvent` supports opt-in page-local aggregation through an event key, numeric increment, and singular/plural labels. A matching row contributes its stored count, is removed, and is recreated at the top with the latest timestamp. Subagent Auto-Clear uses the `subagent-auto-clear` key and increments by the number of runs dismissed. Manual clears and failure rows do not use that key. The aggregate row still participates normally in filtering and the 120-row bound.

Focused checks are `node tests/session-tree-event-targets.test.mjs`, `node tests/events-tree-context-menu-static.test.mjs`, `node tests/streaming-ui-coupling.test.mjs`, `node tests/intercom-main-transcript-suppression-static.test.mjs`, `npx playwright test tests/browser/events-tree-context-menu.spec.mjs --project=chromium`, and `node --check public/app.js`.

- `GET /api/health` and `GET /api/webui-status?detailed=1` for server health, network exposure, tabs, sessions, models/providers, update state, and recent events.
- `GET /api/tabs`, `POST /api/tabs`, `PATCH /api/tabs/<tabId>`, and tab close/delete routes for multi-tab lifecycle management.
- `GET /api/messages?tab=<tabId>&since=<index>` for transcript snapshots or delta refreshes.
- `POST /api/prompt`, `POST /api/follow-up`, `POST /api/steer`, `POST /api/bash`, `POST /api/abort`, and `POST /api/abort-bash` for tab-scoped Pi interaction.
- `POST /api/attachments` for uploaded/generated prompt attachments and inline images.
- `GET /api/path-suggestions?tab=<tabId>&query=<path>` for `@` file/path references with live suggestions.
- `GET /api/bang-suggestions?tab=<tabId>&query=<command>` for optional `@firstpick/pi-extension-bang-command-autocomplete` `!`/`!!` command suggestions.
- `GET /api/path-fast-picks` and `POST /api/path-fast-picks` for server-persisted cwd fast picks.
- `GET /api/native-parity` for the packaged native TUI/Web UI parity matrix.
- `GET /api/settings`, `POST /api/settings`, `GET /api/tools`, `POST /api/tools`, `GET /api/skills`, and `POST /api/skills` for browser-native Pi settings/tool/skill selectors.
- `GET /api/safety-guard/config` and `POST /api/safety-guard/config` for browser-native persisted Safety Guard Setup. The tab-scoped `GET` includes authenticated models plus a per-model supported-thinking map; `POST` validates the effective enabled auto-review selection before writing.
- `GET /api/skill-file` and localhost-only `POST /api/skill-file` for guarded `SKILL.md` editing from tracked skill tags.
- `GET /api/sessions`, `GET /api/session-tree`, `POST /api/switch-session`, `POST /api/session-rename`, and localhost-only `POST /api/session-delete` for resume/tree/session metadata flows. The sidebar uses the separate localhost-only `POST /api/tabs/history/delete`, `/rename` and `/suggest-title` routes described in [Sidebar session actions](#sidebar-session-actions); `/api/session-delete` keeps its request format and still refuses open sessions. The compatibility-named switch endpoint starts the selected session in a new terminal and returns both the new and source tab metadata.
- `GET /api/auth-providers` and localhost-only `POST /api/auth-logout` for provider-auth status and stored-credential removal.
- `GET /api/app-runners`, `POST /api/app-runner`, `POST /api/app-runner/input`, `POST /api/app-runner/stop`, `GET/POST/DELETE /api/app-runner-config`, and `GET /api/app-runner-files` for detected and custom project runners. `POST /api/app-runner-config` replaces project discovery paths with `{ "searchPaths": [...] }` or saves a custom runner with `{ "runner": { ... } }`; invalid path submissions fail atomically and leave the stored configuration unchanged.
- `GET /api/git-root`, `GET /api/git-panel`, and `GET /api/git-commit?hash=<full-hash>` for compact per-terminal-group repository discovery, local status/history snapshots, and bounded read-only commit diffs. `POST /api/git-changes/stage-all` and `POST /api/git-changes/unstage-all` complement the guarded path-level staging routes.
- Authenticated `GET`/`PUT /api/session-summary/preferences` for the allowlisted persistent profile projection and confirmed saves, plus authenticated `POST /api/session-summary/generate` for active-tab `/summary` dispatch. Mutations require same-origin JSON and bounded bodies; authenticated remote clients are allowed by the approved summary policy.
- `GET /api/git-changes`, `POST /api/git-changes/pull`, `GET /api/git-branches`, `POST /api/git-branch`, and `/api/git-workflow/*` for browser Git status, diff, branch, init, commit, push, and PR helpers.
- `POST /api/action-feedback?tab=<tabId>` for feedback on final assistant output and action cards.
- `GET /api/optional-features` for the cached revisioned startup-audit snapshot, including phase, sanitized source/state, summary, reconnect-safe progress, and restart disposition.
- Localhost-only `POST /api/optional-feature-install` for installing or updating one known optional companion through Pi.
- Localhost-only `POST /api/optional-feature-install-batch` for a bounded allowlisted `featureIds` batch. It requires the current audit `revision`, installs sequentially, reports ordered per-feature and aggregate results, and accepts `migration: true` for the combined restore flow.
- Localhost-only `POST /api/optional-feature-migration/recheck` for a bounded read-only audit and `POST /api/optional-feature-migration/dismiss` for persisted **Later** state.
- `GET /api/git-workflow/staged-content?tab=<tabId>` for the read-only bounded staged-content hash used by Guided Git approval binding.
- `GET /api/update-status`, localhost-only `POST /api/update/plan`, `POST /api/update/apply`, and `GET /api/update/transactions/<transactionId>` for fixed command previews, token-bound apply, and in-memory command results. The retired rollback route returns `410 Gone`; native package changes cannot be undone by switching a pointer. Legacy `POST /api/update` and `POST /api/component-update` mutation return `410 Gone`.
- `GET /api/network`, localhost-only `POST /api/network/open`, localhost-only `POST /api/network/close`, `GET /api/remote-auth`, `POST /api/remote-auth`, and localhost-only `POST /api/remote-auth/settings` for trusted-LAN exposure and optional 4-digit PIN authentication when serving non-local browser clients.
On hosts with WebKit's system libraries installed, provision it and include its project explicitly with `npx playwright install webkit && PI_WEBUI_TEST_WEBKIT=1 npm run test:browser`. The browser suite is intentionally separate from `npm test`; it covers browser-only geometry, flag/rollback, and scoped axe checks without making ordinary Node/static tests download browser engines.
When enabled, each click obtains a fresh Turnstile token and UUID-v4, then posts only `{ schemaVersion, idempotencyKey, turnstileToken, issue }` to `POST /v1/submissions`. `issue` is the selected structured wizard state (`categoryId`, `componentId`, `templateId`, `summary`, and declared fields); editable canonical title/body, repository, labels, verdicts, callback URLs, and credentials are never sent. The returned status capability remains only in an opaque in-memory refresh handle for the open dialog. Nothing in this flow uses `localStorage`, `sessionStorage`, cookies, or draft persistence.

## Preserved detailed implementation reference

Local browser UI for [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent).

Pi Web UI gives you a local browser companion for Pi: multi-tab chat, streaming output, model controls, uploads, slash-command helpers, workspace navigation, and optional extension widgets.

> **Security:** Pi Web UI can control the spawned Pi session and run anything that session is allowed to run. It binds to `127.0.0.1` by default. Trusted-LAN opening/closing and Remote PIN auth controls are owned by the optional `@firstpick/pi-package-remote-webui` companion; when enabled, Remote PIN auth persists for later Web UI starts.

## Requirements

- Node.js `>=22.19.0`
- Pi installed and configured
- A modern browser with Server-Sent Events support

## Install

Install the package into Pi:

```bash
pi install npm:@firstpick/pi-package-webui
```

Restart Pi after installation so the Web UI commands are loaded.

## Start from Pi

Run this inside Pi:

```text
/webui-start
```

Open the printed URL, usually <http://127.0.0.1:31415/>. The command opens your browser automatically unless you pass `--no-open`.

Check a running Web UI with:

```text
/webui-status
/webui-status detailed
```

### `/webui-start` options

```text
/webui-start [port] [options] [-- <pi args...>]
```

```text
  [port]             Port shortcut
  --host <host>      HTTP bind host (default: 127.0.0.1)
  --port <port>      HTTP port (default: 31415)
  --no-open          Do not open the browser automatically
  --no-session       Start Pi RPC with --no-session
  --name <name>      Initial Web UI tab name
  --remote-auth      Enable startup PIN authentication for non-local clients
  --no-remote-auth   Disable startup PIN authentication
  -- <pi args...>    Extra arguments forwarded to Pi RPC
```

Examples:

```text
/webui-start
/webui-start 31500
/webui-start --port 31500 --no-open
/webui-start --remote-auth --host 0.0.0.0
/webui-start --name browser -- --model anthropic/claude-sonnet-4-5:high
```

Running `/webui-start` again on the same URL restarts the HTTP server. By default, supervised Pi tabs—including an active model turn—continue in their original Pi processes and reconnect to the replacement server; session-file restoration remains the fallback when no managed tabs exist.

The extension launches its JavaScript bootstrap with the current Node executable when Pi itself runs under Node. For standalone Pi binaries, where `process.execPath` points to Pi rather than Node, it resolves `node` from `PATH`; otherwise Pi would parse the Web UI server flags as its own CLI options.

### `/webui-status` options

```text
/webui-status [detailed] [port] [--port N] [--host HOST]
```

`/webui-status` reports the URL, online state, network exposure, and Remote PIN auth state. `detailed` adds tabs, sessions, models/providers, and recent backend events.

### Native Pi and Web UI updates

The System and sidebar triggers open the same update menu. The menu and existing component buttons share `POST /api/update/plan`, `POST /api/update/apply` and `GET /api/update/transactions/<id>`. A plan accepts exactly one fixed target: `all`, `webui` or `pi`. Selecting an update scope requests the server-generated plan and immediately applies its validated ID and token, without a confirmation dialog. It never sends an arbitrary command. Normal localhost authorization and request validation still apply.

The package-update service detects installed WebUI manifests under the global npm root and the Pi agent npm directory. Commands are fixed argument arrays. It runs `pi update --all`, which also covers the Pi-managed copy, followed by an update of any separate global WebUI copy. It does not run version/capability probes, ownership checks, idle admission, context fingerprints, effect locks, health probes or automatic restarts. One job runs per server, with bounded execution and output; receipts report command exit results. Native lifecycle scripts are not sandboxed. Job state belongs to the current server process, so reconnect can recover it but a process restart does not preserve a new job's history.

Job snapshots include current-step bounded/redacted output, start timestamps, total and completed step counts. The browser displays these through a persistent update card and labels its elapsed-time heuristic as estimated progress. It never reaches 100 while a command runs or converts an error into completion. Explicit successful Pi/npm no-change summaries produce unchanged receipts; all-unchanged jobs omit restart guidance. Unknown output remains ordinary command success, with no additional version probes. Details shows the same job’s command results and returns to its progress card without opening scope selection. Terminal summaries avoid repeating logs; an unchanged compact card omits output, timing and the completion bar. Read-only installation guidance is derived from failed receipts, not a new preflight check.

The older native-update modules and their standalone tests remain for historical recovery compatibility. Their executable/context digests, physical-root exclusion, detached runner, verification and selective-restart contracts do not govern new menu jobs. Existing journal files are not deleted or replayed by the new path.

The launcher can migrate legacy `current.json` and `previous.json` pointers only to a canonical compatible equal-or-newer installed candidate after an isolated real startup and restored-tab probe. A subsequent candidate upgrade must pass the same probe and advances the accepted version floor atomically without replacing the original pointer backups. Both pointers receive immutable backups; old files and runtimes remain for fallback. An incompatible, unhealthy or older candidate retains legacy startup and needs manual attention. This migration is not native-update rollback. Ordinary tab restoration still uses the retained restart descriptor. Startup retries transient `EADDRINUSE` with bounded backoff.

## Standalone CLI

Use the CLI when you want to start the Web UI without first opening terminal Pi:

```bash
npm install -g @firstpick/pi-package-webui
pi-webui
```

```text
pi-webui [options] [-- <pi args...>]
```

```text
  --host <host>       HTTP bind host (default: 127.0.0.1)
  --port <port>       HTTP port (default: 31415)
  --cwd <path>        Start the first Pi terminal in this working directory
  --pi <command>      Pi executable to spawn (default: bundled dependency, then "pi")
  --no-session        Start Pi RPC with --no-session
  --name <name>       Initial Web UI tab name
  --remote-auth       Enable startup PIN authentication for non-local clients
  --no-remote-auth    Disable startup PIN authentication
  --output-mode <mode>  Web UI output default: normal or compact-v1
  --migrate-optional-features  Migrate audit-selected legacy optional features
  --migration-dry-run  Print the startup migration plan without package mutation
  -h, --help          Show help
  -v, --version       Print version
```

If `--cwd` is omitted, the server starts first and the browser asks for the first terminal CWD.

Examples:

```bash
pi-webui
pi-webui --cwd ~/src/my-project
pi-webui --host 0.0.0.0 --remote-auth --cwd ~/src/my-project
pi-webui --port 3000 -- --model anthropic/claude-sonnet-4-5:high
pi-webui --output-mode compact-v1
PI_WEBUI_PI_BIN=/path/to/pi pi-webui --no-session
```

Environment variables:

- `PI_WEBUI_HOST` and `PI_WEBUI_PORT` set the default bind address.
- `PI_WEBUI_PI_BIN=/path/to/pi` selects the Pi executable when `--pi` is not passed.
- `PI_WEBUI_REMOTE_AUTH=1` starts with Remote PIN authentication enabled.
- `PI_WEBUI_OUTPUT_MODE=normal|compact-v1` sets the server default for newly auto-negotiated browser connections.
- `PI_WEBUI_RPC_SUPERVISOR=0` opts out to the legacy server-owned Pi transport only when the current scope has no live managed tabs. Use explicit shutdown before disabling or downgrading; fallback startup refuses to create duplicate direct children for a live managed scope.
- Pi Web UI automatically injects a loopback `PI_WEBUI_RECOVERY_URL` and a bearer `PI_WEBUI_RECOVERY_TOKEN` into spawned Pi RPC processes. Managed RPC children receive a lower-privilege credential derived from the private supervisor token, so retained tabs stay authorized across server-only restarts without persisting another secret. The authenticated endpoint can only create a separate plan-only recovery tab; keep any manually supplied token private.
- `PI_WEBUI_SETTINGS_FILE=/path/to/settings.json` authoritatively overrides the private Web UI settings file (normally `~/.pi/webui/settings.json`) and disables automatic import from the old XDG location.
- `PI_SESSION_SUMMARY_CONFIG_FILE=/path/to/session-summary.json` overrides the private session-summary profile (normally `~/.pi/agent/session-summary.json`), primarily for isolated tests or managed deployments.
- `PI_WEBUI_FAST_PICKS_FILE=/path/to/paths.json` overrides saved cwd fast-pick storage.
- Optional feature install/update actions use the selected Pi executable (`--pi` or `PI_WEBUI_PI_BIN`) so registration and package storage stay owned by Pi.
- `--migrate-optional-features` is the explicit unattended opt-in for migrating every audit-selected legacy companion sequentially. Migration never starts implicitly from an environment variable.
- `--migration-dry-run` prints the sanitized startup audit/migration snapshot and performs no optional package or settings mutation. If both migration flags are supplied, dry-run wins.
- `PI_BANG_AUTOCOMPLETE_INCLUDE_HISTORY=1` lets optional bang-command autocomplete include local fish/bash/zsh history executables.
- `PI_BANG_AUTOCOMPLETE_RUNTIME_STORE_PATH=/path/to/runtime.json` overrides the runtime store shared with `@firstpick/pi-extension-bang-command-autocomplete`.

### Persistent session titles and summaries

The package registers `/summary` and `/summary-setup` in native Pi and explicitly loads the same extension in each Web UI tab. The feature is opt-in: loading the package makes no summary-model request until setup is reviewed and confirmed. Setup defaults to `openai-codex/gpt-5.6-luna` with `low` reasoning when that authenticated model is available; it never silently falls back to another provider or model.

`/summary-setup` selects the dedicated model/reasoning level, automatic generation, generated-title behavior, editable title and Markdown-summary prompts, and optional latest-summary context injection. Preferences are stored privately in `~/.pi/agent/session-summary.json`. The immutable code-owned system instruction is not editable. The browser exposes the same profile through **Common Pi options → Session Summary Setup**; the first Summary-button click opens setup, and confirmed setup immediately generates the first result.

After each true settled agent turn, enabled automatic generation runs as a bounded background request without starting another agent turn or delaying Pi's settled state. It sends active-branch user text, final assistant text, and tool names only. Thinking, images, tool arguments/results, credentials, hidden metadata, and previous summary control/display entries are excluded. One validated JSON response supplies both a title candidate and Markdown summary. Requests have a 90-second limit, no automatic retry, and a five-minute automatic-failure cooldown; manual **Refresh** may retry after the underlying problem is corrected.

Successful summaries are append-only, branch-aware Pi session state. Native `/summary` shows basic Markdown output. Web UI automatic updates remain silent; its header/composer Summary action opens a non-blocking sanitized Markdown overlay with copy and refresh controls. The last successful result survives provider, timeout, parse, and stale-branch failures. Generated names never overwrite explicit `/name`, `--name`, or browser tab names. The first eligible generated title applies immediately; later changed candidates require the configured cadence (three settled user turns by default) and the title prompt tells the model to retain the name unless the primary goal or scope changed substantially.

Main-agent context injection is off by default. When explicitly enabled, exactly one latest active-branch summary is added ephemerally as reference-only data; historical, display, and RPC summary messages are filtered out. Authenticated remote Web UI clients may configure and trigger summaries after the same privacy/cost confirmation. No credentials, raw transcript, or provider payload is returned through the summary HTTP APIs. To pause recurring calls without deleting prompts or prior results, turn off **Generate automatically** in setup. To roll back operationally, keep it off and use `/summary` only when needed.

#### Workspace Session Summaries and Peer Coordination

The extension exposes `/summary workspace` and the agent-facing `workspace_session_summaries` tool to discover summaries from other Pi sessions in the same canonical working directory.

- **Live Transport & Availability:** When the optional `pi-intercom` extension bus is present, connected same-CWD peers exchange summaries over namespace `firstpick/session-summary/v1` without transcript pollution or model turns. When pi-intercom is absent or disconnected, the feature falls back to read-only persisted session discovery and explicitly reports that live peer status is unavailable.
- **Privacy & Safety:** The shared projection never includes raw transcript entries, thinking, images, tool arguments/results, provider payloads, or session-file metadata. Before live publication and display, bounded generated-summary prose is redacted for recognized credential families, labelled secret/token values, private-key blocks, and Unix/Windows session paths. Because generated prose is free text, detection cannot prove that every semantically sensitive string is a credential; treat connected same-user, same-CWD peers as the local trust boundary and avoid placing secrets in prompts or summaries.
- **Coordination Semantics:** Tool output and guidelines instruct agents to compare semantic overlap across goals, files/symbols, decisions, and next steps, and to coordinate via `intercom` before performing writes when material overlap exists or ownership is unclear. Summaries never send automatic messages, apply locks, or assign ownership automatically.

Troubleshooting:

- If the configured model or authentication is unavailable, run `/login` or choose another explicitly available model in `/summary-setup`; the previous successful result is retained.
- A malformed or unsupported future config fails closed and is never overwritten automatically. Correct or move the private config, then rerun setup.
- In `--no-session` mode, generation can work in memory but is reported as non-durable.
- `/summary refresh` or the overlay **Refresh** action forces a bounded manual update without provider fallback.
- `/summary workspace` displays same-canonical-CWD workspace summaries from active live peers and persisted session files.

### Optional-feature startup audit and migration

Every Web UI server start performs one bounded, read-only startup audit of optional features before the first normal Pi RPC tab starts. HTTP diagnostics and the browser are available immediately: the persistent status surface shows **Checking optional features…** and elapsed time while the browser reads the server-owned cached snapshot. The browser never scans package directories or Pi settings itself. A successful audit reports a truthful **Core ready · N optional features ready** summary and automatically dismisses that non-actionable confirmation after five seconds; actionable, degraded, and failed states remain visible until resolved. Fresh minimal installs and upgrades whose companions are already registered or enabled as top-level resources require no confirmation.

When an older bundled Web UI feature needs restoration, the banner offers **Migrate…** and **Later**. **Migrate…** opens the single combined confirmation—there is no separate review screen. Previously enabled features are preselected, previously disabled features and features disabled in this browser are not, and the expandable **Choose features** area can adjust the batch. **Later** persists the dismissal so the migration banner does not return on every server start; a non-blocking **Migrate…** action remains in the Optional features panel.

Confirmed installs run one at a time through the selected Pi CLI. Progress is server-owned and reconnect-safe: the UI reports `Installing N of M: <name>`, elapsed time, ordered per-package results, and bounded localhost installer-output tails without inventing percentages. A browser refresh or SSE reconnect fetches the current cached snapshot rather than restarting the operation. Partial failure preserves successful rows and provides **Retry failed** plus **Copy commands**. On full success, an idle affected tab restarts automatically with a visible notice. If it is busy, work is not interrupted and a deferred **Restart tab** action appears.

Duplicate package/top-level ownership is never loaded twice. The audit safely excludes the top-level copy, and the conflict alert names only source kinds (`Pi package` and `top-level resource`), never raw host paths. **Copy recommended fix** copies the safe ownership recommendation: keep the registered package canonical, disable/remove the duplicate top-level extension/skill/prompt/theme alias, then **Recheck**. The current backend intentionally exposes no browser mutation route for alias removal.

Troubleshooting:

- **Recheck** in a conflict warning reruns the read-only audit after a manual ownership repair.
- **Reload** in the startup warning runs the read-only audit again. If companions are ready, it sends `/reload` to the thread that was active when you clicked. For a draft, the retry stops after the audit. The warning shows any failure and lets you retry.
- **Retry failed** reruns only failed migration packages; successful registrations remain intact. **Copy commands** copies exact allowlisted `pi install npm:<package>` commands for manual host-side diagnostics.
- `pi-not-found`, permission, network, timeout, and post-install verification failures remain per-package terminal states with an actionable hint and bounded output tail.
- A stale confirmation is rejected with `409`; the browser silently refetches and retries when the candidate set is unchanged, or reopens the same combined confirmation when choices materially changed.
- Remote authenticated browsers may view sanitized audit status but cannot start installs, migration, dismissal, or recheck mutations; perform those actions from localhost.

### Persistent interface settings

Pi Web UI stores user-scoped settings in `~/.pi/webui/settings.json` by default. When that file is absent, a valid prior `$XDG_CONFIG_HOME/pi-webui/settings.json` (or `~/.config/pi-webui/settings.json`) is imported once without modifying or deleting the old file. An existing new file always wins, including when it is malformed, and `PI_WEBUI_SETTINGS_FILE` remains isolated from this migration. Writes use a private same-directory temporary file, atomic replacement, and a bounded same-host process lock; newly created settings files and directories use private permissions on supported platforms.

### Durable Pi session continuity

Continuity is scoped to the resolved private Pi agent/config root and Web UI port. A replacement server must use the same root and port; changing ports creates a different scope and does not migrate active tabs. The supervisor communicates only over per-user local IPC (an owner-private Unix-domain socket on POSIX or a local named pipe on Windows) with a private random credential and incarnation fencing. Runtime state and metadata are private (`0700` directory and `0600` files on POSIX), bounded, and secret-key sanitized. Supervisor credentials, IPC paths, and raw private state are not exposed to browser APIs, server diagnostics, logs, or Pi child environments.

Updates preserve already-running supervised Pi processes, so an active tab continues with the Pi/runtime code it already loaded. Newly created or explicitly reloaded tabs use the newly installed versions. Additive supervisor protocol-minor changes are compatible; a protocol-major mismatch with live children fails closed instead of replacing the supervisor or spawning duplicates. Roll forward to a compatible Web UI rather than killing a healthy supervisor that owns active work.

Continuity deliberately excludes app runners: server restart stops their process trees, and they must be started again after reconnection. Package update commands do not restart the server automatically. It also does not preserve browser drafts, SSE connections, arbitrary extension memory, or an active request across supervisor failure, OS reboot, power loss, or machine restart. Session files can still restore durable transcript history after those failures, but they cannot resume the same in-flight model request.

### Compact live output mode

Normal output is the default. In the sidebar, open **Controls → Output processing**, select **Compact**, and click **Apply**. The same persisted server default is also available under **Settings → Browser workflow → Output processing**. Alternatively, set `--output-mode compact-v1`, `PI_WEBUI_OUTPUT_MODE=compact-v1`, or `outputModeDefault` directly. Precedence is explicit CLI flag, then environment variable, then the persisted setting, then `normal`.

The browser negotiates `compact-v1` per EventSource connection (`outputMode=auto&outputModeProtocol=1`), so normal and compact clients can share one Pi tab. A browser only enables compact handling after the protocol-1 acknowledgement; an older server gets one normal-mode reconnect instead. The server default applies only to `auto` clients, and active auto streams change representation at a semantic boundary.

The included compact-mode metric measures deterministic post-parse serialized JSON byte-work only (`R + 2×S`) and semantic parity; it does not claim wall-clock improvement, lower DOM CPU, reduced network latency, or higher model token/s.

### Codex subscription usage authentication

`lib/codex-usage-auth.mjs` resolves the legacy `openai-codex` credential first. If that login is absent or its provider no longer supports OAuth, it checks `openai` only when the runtime advertises subscription OAuth. A usable legacy login keeps precedence. Reads and lock-safe refreshes use the selected provider's storage key; the adapter never copies or migrates credentials and never resolves the unified OpenAI provider's API-key fallback for subscription usage. Login guidance follows the runtime's available subscription provider.

The new Sign in with ChatGPT flow stores `clientId` and scopes including `chatgpt.tokens.use.direct`. Those credentials target the public OpenAI API, not the existing `https://chatgpt.com/backend-api/wham/usage` fetcher. The adapter returns `unsupportedReason: "chatgpt-direct-token"` without refreshing or returning an access token. It repeats that check inside and after the credential lock to handle concurrent login changes. The legacy reader returns a sanitized `501` explanation before any backend request when given this direct-flow credential. The public usage route first tries Codex CLI and can succeed independently of Pi's login. Do not forward direct-flow tokens to ChatGPT backend endpoints; see [OpenAI's models and inference guidance](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

`lib/codex-cli-usage.mjs` launches `codex app-server --listen stdio://` without a shell, normalizing standard Windows npm shims to Node plus the installed Codex entry point. Its JSONL session sends `initialize`, the `initialized` notification, `account/read` with `refreshToken: false`, and `account/rateLimits/read` with null params. Only a `chatgpt` account can reach the rate-limit read. It never starts threads or turns, starts login flows, consumes reset credits, or supplies credentials to unsolicited server requests. CLI-managed authentication may perform its own normal refresh.

The client bounds each stdout record to 1 MiB and total stdout and stderr to 4 MiB each. Stderr is drained but never retained or published. A 15-second overall deadline bounds the request sequence. Cleanup closes stdin, waits 300 ms, terminates the owned process tree if necessary, and waits another second before destroying pipes. Windows tree termination uses the existing bounded taskkill helper. A scoped parent-exit handler also terminates an in-flight child and is removed after cleanup. Only allowlisted, bounded quota windows, plan labels, bucket labels, and numeric credit balances survive the projection; raw account data and provider error bodies are discarded.

`lib/codex-usage-source.mjs` coalesces concurrent reads and caches successful normalized snapshots for 30 seconds. `?refresh=1` bypasses a completed cache but joins an in-flight check. CLI success returns `source: "codex-cli"` and does not resolve Pi authentication. CLI failure tries the existing legacy reader, whose `source: "chatgpt.com"` snapshot gains a static `sourceNotice`. When both fail, only sanitized CLI guidance and a generic fallback explanation reach the browser. The browser includes source and notice in its structural signature so equal-shaped results still redraw when the account source changes. It displays the CLI-account warning without trying to compare identities or infer equivalence with Pi's direct ChatGPT allowance.

Focused coverage includes provider compatibility, refresh and lock races, protocol framing, login-mode gating, secret stripping, read-only method sequences, malformed and oversized output, timeout, cancellation, process-tree cleanup, cache expiry and coalescing, source changes, and the actual HTTP route. `tests/fixtures/fake-codex-app-server.mjs` supplies deterministic peers without real authentication or inference. Run these from the package:

```bash
node tests/codex-cli-usage.test.mjs
node tests/codex-usage-source.test.mjs
node tests/codex-usage-http.test.mjs
node tests/codex-usage-auth.test.mjs
node tests/mobile-static.test.mjs
```

Protocol reference: [Codex App Server](https://developers.openai.com/codex/app-server). A live usage-only smoke check with Codex CLI 0.162.1 returned a subscription snapshot; no thread or model turn was created.

### Codex subscription Fast mode

The optional `@firstpick/pi-extension-codex-fast-mode` companion adds `/fast-mode` and a **Normal / Fast / Ultrafast** selector under **Codex Usage**. Normal is the default and state is scoped to the active Pi session branch. The browser asks the extension to change mode and renders the extension-published `codex-fast-mode` status; it does not inspect ChatGPT credentials or rewrite provider requests itself.

A fresh Pi draft uses the companion manifest flag `piWebUi.speedSettings` to include the browser commands from `codexSpeedSettingsCommands`. Once RPC starts, the registered commands take precedence. The server checks the exact extension command before dispatch, rejects busy writes before the compaction queue and keeps settings out of conversation titles. The setup menu requires a terminal.

Fast marks subscription-backed `openai-codex` / `openai-codex-responses` requests with `service_tier: "priority"`. Ultrafast uses `service_tier: "ultrafast"` only for matching eligible model metadata and serialized requests. The RPC status `codex-fast-mode-scope` supplies the supported `ultrafast` IDs and optional `bound` model ID. Without it, the adapter retains the older Astra-only eligibility rule. Upstream account and model eligibility remain authoritative. Ultrafast costs up to 8× Standard included usage or 6× purchased-credit/pay-as-you-go usage, subject to workspace terms; the browser asks for cost confirmation before selecting it.

The extension status values are `off`, `on`, and `ultrafast`. `public/codex-speed-mode.mjs` normalizes them to `normal`, `fast`, and `ultrafast`. `GET /api/codex-fast-mode` adds `mode` and `ultrafastModelEligible` while retaining `enabled`. `PUT` accepts `{ mode }` or the legacy `{ enabled }`, rejecting invalid or contradictory intent. Legacy true selects Fast and false selects Normal. Mutation completion requires an exact extension-published mode, not just an enabled boolean, so rejected Fast/Ultrafast transitions cannot look successful.

Mode changes are blocked while the active tab is busy. Server and browser checks gate Ultrafast on the exact subscription provider, API, and extension-listed model ID without inferring plan access. Disabling the optional feature turns either enabled override off before hiding its integration. The offline HTTP harness and browser-state tests cover legacy writes, invalid intent, model gating, exact mode confirmation, cancellation of the cost prompt, and disable-off-first handling.

## Main features

### Custom themes

Open **Controls → Interface → Theme → Customize…** to start from the current browser theme. The responsive dialog exposes visual controls for Pi’s exact 51 required theme tokens and optional `thinkingMax`, variables, export colors, and advanced JSON. Valid edits stay synchronized and preview immediately; malformed JSON, invalid values, missing variables, and cycles remain editable but do not replace the last valid preview and cannot be saved.

Preview is temporary: it does not write local storage, a theme file, Pi settings, or the browser’s Light/Dark slots. **Cancel** (including Escape) restores the opening WebUI theme, scheme presentation, meta color, and that theme’s custom background. **Reset draft** returns to the initial editor draft without changing saved settings. Light, Dark, and Auto continue to behave exactly as the normal theme picker defines them; only an explicit normal picker choice uses the existing persistent selection path.

Save destinations are server-derived:

- **This project** writes `<active trusted cwd>/.pi/themes/<name>.json` and is disabled unless Pi has a saved trusted-project decision for that active tab.
- **Global themes** writes `<PI_CODING_AGENT_DIR>/themes/<name>.json` (normally `~/.pi/agent/themes/<name>.json`).

An existing same-scope target requires a second confirmation naming the exact scope and file. Changing the draft, name, or destination invalidates that confirmation; a changed-on-disk file is not overwritten from stale confirmation. Bundled and opposite-scope name collisions are rejected. Saving refreshes the WebUI catalog and adds a **Project** or **Global** badge, but deliberately does not select the theme or mutate Pi/browser settings. To use the file in Pi TUI, run `/reload` or restart Pi, then choose the custom theme with `/theme`; no disruptive reload is triggered automatically.

## Native Pi command coverage

| Status | Commands and behavior |
| --- | --- |
| Implemented | `/model`, `/scoped-models`, `/settings`, `/summary`, `/summary-setup`, `/safety-guard-setup`, `/git-workflow-setup`, `/tools`, `/skills`, `/copy`, `/name`, `/session`, `/clone`, `/logout`, `/new`, `/compact`, and `/reload` use browser-native dialogs, the summary overlay, or structured native-command cards. |
| Degraded / browser-specific | `/theme` changes the browser Web UI theme only; `/export` supports no-path HTML downloads plus explicit new `.html`/`.jsonl` server paths; `/hotkeys` lists Web UI shortcuts; `/fork`, `/tree`, `/login`, and `/resume` have browser flows with documented gaps. |
| Unsupported in Web UI | `/import`, `/share`, `/changelog`, and `/quit` return structured unavailable output instead of raw HTTP errors. |

Sensitive native flows use shared trust-boundary guards: localhost-only APIs, trusted-context checks for LAN clients, confirmation-oriented dialogs, and session-directory confinement for session file operations.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Open the command palette. |
| `Ctrl/Cmd+L` | Open the model selector. |
| `Ctrl/Cmd+P` / `Shift+Ctrl/Cmd+P` | Cycle scoped or available models forward/backward. |
| `Shift+Tab` | Cycle thinking effort. |
| `Ctrl/Cmd+T` | Toggle thinking-output visibility. |
| `Ctrl/Cmd+O` | Toggle global expansion for tool and bash output cards. |
| `Alt+Enter` | Queue the composer as a follow-up. |
| `Alt+Up` | Restore the latest observed steering/follow-up queue snapshot into the composer. |
| hold `Esc` | Abort active user bash first, then active agent work. |
| `Ctrl/Cmd+C` in an empty, focused composer | Clear the prompt. |
| `Ctrl/Cmd+F` | Search the transcript. |

## Interface reference

Product screenshots are maintained in the [user-facing README](README.md#feature-gallery). The notes below preserve detailed behavior for contributor reference. Unless noted otherwise, actions apply to the active tab and its current working directory.

### Main window

- **What it is:** The primary Web UI workspace for Pi, with terminal tabs, chat transcript, live assistant output, footer metrics, prompt composer, attachments, and side-panel controls in one browser view.
- **What you can do:** Run multiple Pi sessions, send prompts or follow-ups, monitor tokens/cache/cost/context/git/model state, attach files, launch quick actions, and control the active session without returning to the terminal.

### Workspace dashboard

- **What it is:** The project home base for an active Web UI tab, combining cwd, model, context, git, queue, session, and activity status.
- **What you can do:** Start or resume work, verify the tab is pointed at the right project, jump into common session/workspace actions, and spot queued or active work before prompting.

### Control panel

- **What it is:** The side rail for Web UI state and settings, including model, thinking effort, session/workspace controls, theme, optional companions, Remote WebUI, updates, notifications, and usage widgets.
- **What you can do:** Change model or effort, compact/manage sessions, toggle notifications, check or install optional packages, run confirmed updates/restarts, and manage remote/PIN controls when the remote companion is loaded.

### Working-directory picker

- **What it is:** A browser-native cwd chooser used at first launch and for per-tab working-directory changes.
- **What you can do:** Search and browse project paths, choose recent or saved directories, create a new directory, and start or move a Pi tab into the selected workspace.

### App runners

- **What it is:** A project runner detector for common stacks plus browseable custom runners and project discovery paths from `.pi-webui-runners.json`.
- **What you can do:** Launch dev servers, tests, builds, scripts, and custom commands from the active cwd, pass arguments, watch pinned live output, and send line-oriented stdin to interactive runners. Windows runners use ConPTY through the optional `node-pty` dependency so Bash/Node scripts receive a real TTY; set `PI_WEBUI_APP_RUNNER_PTY=off` to force the pipe fallback.
- **Project discovery paths:** The app-runner dialog stays reachable even when nothing is detected, so you can add extra directories to scan for shell and Python scripts. Paths are project-local and relative to the resolved project root (`.` means the project root itself), are browseable from the dialog, and are saved beside custom runners.

`.pi-webui-runners.json` uses a backward-compatible version 2 shape; a missing `searchPaths` array simply means no extra directories are scanned:

```json
{
  "version": 2,
  "searchPaths": ["tools", "ops/scripts"],
  "runners": [
    { "id": "start-dev", "label": "Start dev", "command": "./", "path": "dev/scripts/start.sh", "args": [] }
  ]
}
```

### Queue manager

- **What it is:** The queue surface for follow-up prompts, steering messages, user bash work, and loaded prompt lists while a tab is busy or ready.
- **What you can do:** Create or load prompt lists, run batches when supported, see pending queued messages, and decide whether prompts sent during an active run should steer the current agent or wait as follow-ups.

### Thinking effort picker

- **What it is:** A thread-bounded browser picker in the Git footer for Pi's model thinking/reasoning effort setting.
- **What you can do:** Switch between `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max` for the active thread (or draft before first send), confirm the effective or pending effort in the footer, and tune speed/cost/quality without affecting other open threads.

### WebUI session defaults (`Controls → WebUI defaults`)

- **Storage:** `sessionDefaults` in `~/.pi/webui/settings.json` (`{ model: { provider, modelId } | null, thinkingLevel: string | null, thinkingOutputVisible: boolean | null }`), normalized and merged atomically by `lib/server/settings-store.mjs`.
- **HTTP API:** `GET /api/webui-defaults` and `PUT /api/webui-defaults` (registered in `lib/server/route-policy.mjs` under `system-network`, `tab: "none"`). `PUT` validates partial patches, invalidates `draftModelsCache`, and broadcasts `{ type: "webui_defaults_changed", defaults }` to connected clients.
- **Lifecycle:** `createTab` applies persisted WebUI defaults via RPC (`set_model`, then `set_thinking_level`) only for brand-new threads (`!sessionFile`) and after `new_session`, skipping any field explicitly overridden by `--model`/`--provider`/`--thinking` CLI flags. Resumed, forked, restored, or reloaded tabs keep their own session transcript model and effort. `GET /api/models?draft=1` surfaces effective defaults for draft thread previews.

### Scoped models

- **What it is:** A Web UI editor for `/scoped-models`, project/global model scope rules, and model cycling order.
- **What you can do:** Search available models, enable or disable scoped entries, inspect the effective model source, and save model choices so future prompts and tabs use the intended provider/model.
- **Browser implementation:** `public/scoped-models-editor.mjs` holds the pure state helpers (`normalizeScopedModelsResponse`, `scopedPickerMode`, `classifyScopedPatterns`, `createScopedEditorDraft`, `convertDraftToVisual`, `buildScopedSaveRequest`, `scopedSaveDroppedPatterns`, `groupScopedCatalog`/`filterScopedGroups`) and `createScopedModelsEditor`, which renders into the shared native command dialog through an injected adapter. `normalizeScopedModelsResponse` accepts the older `{models, patterns, source}` shape and marks it read-only because it has no `revision`. Absent layers stay `null`; an explicit Project `[]` stays `[]`.
- **Profile:** `piProfileAgentDir` in `lib/agent-backend.mjs` mirrors Pi's `--agent-dir` parsing (last occurrence before `--`, `~` expansion, relative to the Pi spawn cwd) ahead of `PI_CODING_AGENT_DIR`. The server resolves it per context cwd for the settings accessor, the draft catalog (auth, models, settings and cache signature) and `webuiDefaultsPayload`. `normalizePiProfilePath` handles file URLs and Windows shell drive paths before the absolute path check. For No Project, WebUI anchors a relative profile path to the launch folder before spawning Pi in the new private folder. Under OMP the forwarded flag is ignored.
- **Draft preview:** `resolveDraftPreviewModel` uses `scopedStartupModel`, mirroring Pi's startup in `main.js`: an explicit draft choice, then a WebUI or CLI model override, then the saved Pi default if it is in the resolved scope (`footerScopedModelScope.models`, server order), then the first scoped model, then the normal defaults. The editor's `onSaved` re-syncs a draft preview before `scoped_models_changed` arrives.
- **Footer ownership:** `app.js` keys the footer scope by owner (`tab:<id>:<cwd>` or `draft:<draftId>:<cwd>`). A tab keeps its ID across a workspace change, so `webui_cwd_changed` records the new cwd on the local tab record and reloads the models. Requests for `/api/tabs`, `/api/models` and `/api/scoped-models` use `scopeSensitiveRequestKey`. Both `webui_cwd_changed` and `scoped_models_changed` advance the revision so a refresh cannot reuse an earlier tabs snapshot or model list. Other endpoints coalesce as before. When the catalog reports `rpcRunning: false`, discard any cached shortlist. The picker shows the catalog error and Retry, suppressing the accompanying scope lookup warning. `beginFooterScopedModelsLoad` clears the list when the owner changes, `applyFooterScopedModelsResult` ignores any response older than the latest request serial, and `footerScopedPickerMode` reports `loading` while the active owner differs from the loaded one. `setFooterModelPickerOpen(true)` redirects the `unconfigured` mode to `openModelCatalogPicker`, whose draft branch stores the choice with `setActiveDraftSelection` instead of calling `/api/model`.
- The editor loads `GET /api/models` and `GET /api/scoped-models` for the captured tab or draft (`draft=1` with optional `cwd`). For checklist conversion, `POST /api/scoped-models/resolve` accepts the current pattern lines plus any `provider/model` lines missing from the catalog, in one request. Each returned model carries the first matching `scopePattern`, and `matchedPatterns` lists every line that matched a model, including lines whose models an earlier line claimed. On load the editor sends the saved non-catalog `provider/model` lines of both layers in one request; lines Pi matches by prefix (`openai/gpt-5` → `openai/gpt-5-mini`) become patterns (`classifyScopedPatterns(…, matched)`), the rest stay unavailable. If that request fails, the editor warns the user and protects all unclassified lines as patterns until refresh. This keeps confirmation active even when a later conversion succeeds. The editor expands each line in place, keeping exact and unavailable IDs in order. The warning and confirmation compare the outgoing IDs to the saved patterns.
- `PUT /api/scoped-models` takes `{target, patterns, revision}`. Under Pi's settings lock, the server checks the loaded revision against the snapshot used for the merge, backs up the original, checks for intervening edits and atomically replaces the file. A successful change invalidates the draft cache and broadcasts `scoped_models_changed`. The editor blocks edits during confirmation, conversion and saving.
- A 409 keeps the edits and displays the server message. Only `CONFLICT` or an older response without an error code suggests refreshing. A 200 with `refreshError` means the write succeeded but catalog refresh failed. The picker offers Retry.
- **Footer catalog failures:** `footerModelCatalogError` records a failed `/api/models` for the current owner; `footerScopedPickerMode` reports `error` instead of `unconfigured`/`no-models` while it is set. An owner change clears `availableModels`. A draft whose scope route returns 404 (older server) uses `enabledModels` from `/api/models`, and an empty list there is `unconfigured`.
- Run `node tests/scoped-models-settings.test.mjs`, `node tests/scoped-models-http.test.mjs`, `node tests/scoped-models-agent-dir.test.mjs`, `node tests/api-recovery.test.mjs`, `node tests/scoped-models-editor.test.mjs` and `npx playwright test --project=chromium tests/browser/scoped-models-editor.spec.mjs`.

### Tools setup

- **What it is:** A browser selector for active and available Pi tools. The standalone tools extension owns the TUI `/tools` command.
- **What you can do:** Search or toggle tools, pin the current session branch, save a global default, configure an exact provider/model profile, or return a scope to inherited behavior. A successful model change immediately recomputes unpinned tools.

### Skills setup

- **What it is:** A browser selector for skills discovered in the active Pi session. The standalone skills extension owns the TUI `/skills` command.
- **What you can do:** Find skills by name or description, pin the current session branch, save a global default, configure an exact provider/model profile, or return a scope to inherited behavior. A successful model change immediately recomputes unpinned skills while preserving `disableModelInvocation` filtering and explicit disabled-skill blocking.

Session-specific tool and skill choices are independent and always win when their branch is resumed or selected in `/tree`. Exact model profiles are keyed by case-sensitive provider/model ID pairs and are stored as an array under settings-envelope version 8. Each profile contains nullable tool and skill selections: `null` inherits, while an empty array explicitly enables none. Legacy branch entries remain explicit pins; version-2 branch entries add `explicit` and `inherit` modes. Global and exact-model defaults are stored in the private Pi Web UI settings file (normally `~/.pi/webui/settings.json`) and do not mutate an explicit current session.

`webui-rpc-helper.mjs` owns the browser session's resource lifecycle in RPC mode. It captures or resolves an immutable runtime fallback, recomputes on session/tree/model events, and fences asynchronous model changes before applying them. HTTP model-profile writes validate the exact authenticated model and update the latest locked settings snapshot so concurrent writers and temporarily unavailable names are preserved.

`@firstpick/pi-package-qt-webui` consumes this package as the canonical tool/skill state owner. Its backend imports `webuiSettingsFile()`, `readWebuiSettings()`, `updateWebuiSettings()`, and the resource-selection helpers rather than copying the settings schema or lock protocol. Qt global and exact-model writes therefore merge into the same `resourceDefaults`, and its Pi helper uses the same `webui-tools-config` and `webui-skills-config` version-2 branch entries for session explicit/inherit state. Qt-only sampling remains outside this contract. Each Qt resource-state request reads the latest shared settings; there is no direct process-to-process synchronization.

### Optional features

- **What it is:** A Pi package manager for Web UI-aware extensions, prompts, themes, and optional dashboards. Optional companions are separate from the Web UI core install.
- **What you can do:** See whether each companion is enabled, disabled, registered, local, migratable, missing, conflicting, or updateable; use separate **Enable/Disable** and **Setup** actions for configurable loaded companions; open browser-native Skills Setup and Tools Setup from the loaded TUI command companion rows; keep per-row Install/Update actions; restore previous companions through one combined confirmation; use panel-level **Install all** or section-level **Install missing** for missing/unregistered packages only; and recover partial failures with **Retry failed** or **Copy commands**. Native questionnaires read and update the active session's real `questionnaire` tool state through direct **Enable/Disable** controls and do not expose a separate setup action. Batches run sequentially through Pi, continue after individual failures, and auto-restart an idle affected tab while deferring **Restart tab** when it is busy.
- **Prompt-impact metadata:** The checked baseline is `reports/pi-default-system-prompt-evaluation.md` at the repository root. `OPTIONAL_FEATURES[].promptImpact` stores the browser indicator class. Package-level bundled skill declarations count as initial prompt text; tool schemas and ordinary user or tool messages stay outside this indicator.

### `/btw` side questions

- **What it is:** A Web UI widget for the optional `/btw` side-question extension, keeping quick questions separate from the main agent flow.
- **What you can do:** Ask short side questions without derailing the main chat, inspect live output, steer or stop the side thread, and transfer useful context back into the main prompt when needed.

### Guided Git workflow

- **What it is:** A guided browser workflow for staging changes, generating commit messages with an optional one-shot fallback model, committing, pushing, and optionally creating a pull request.
- **What you can do:** Configure separate primary and fallback reasoning efforts, run the stage/message/commit/push steps, choose generated short or long commit messages, type a manual message, create or confirm PR branch names, review generated PR text, and push only after confirmation.

### Git branch picker

- **What it is:** A footer branch picker backed by the active tab's current Git repository.
- **What you can do:** View the current branch/repo, switch local branches, create and switch to a new branch, and get warnings when a branch change could affect active agent work.

### Git diff viewer

The Git Changes browser tests in `tests/browser/ui-polish-local-git.spec.mjs` check that the navigation list and diff sections follow the same filename order across directories. With a partially staged file in a temporary repository, they also verify that each navigation entry targets its own diff, folding one copy survives refresh without hiding the other, and the first diff remains visible with a long file list.

- **What it is:** A browser diff dialog for current Git changes in the active workspace.
- **What you can do:** Review staged, unstaged, untracked, and incoming changes; jump between files; see additions/deletions with line numbers; and inspect text previews before asking Pi to edit, commit, or create a PR.

### Codex usage

- **What it is:** A side-panel usage widget for Codex-family subscription-backed models.
- **What you can do:** Refresh usage, monitor short-window and weekly limits, see reset timing, and decide whether to switch models or delay large prompts.

### Pi stats dashboard

- **What it is:** The browser overlay from the optional stats companion, summarizing token, cost, cache, prompt/context, model, session, and command usage.
- **What you can do:** Filter by time range, refresh analytics, review daily/model/session breakdowns, inspect cost and cache behavior, and calibrate prompt estimates for more accurate local usage visibility.

Useful browser endpoints exposed by the local server include:

For local development, run the checkout helper directly, for example:

```bash
./dev/scripts/start-webui.sh --dev --cwd /path/to/project
```

The `--dev` helper checks this checkout's local npm dependencies before launch, applies available local updates, and force-refreshes `@earendil-works/pi-coding-agent` to the latest npm version so stale bundled Pi runtime packages do not break extension loading. Set `PI_WEBUI_DEV_SKIP_UPDATE=1` to skip this preflight for offline or intentionally pinned local testing.

### Browser checks

Use the [shared GUI workflows](docs/gui-workflows.md) to choose draft and file-editing checks. Update each tested route’s evaluation in place and keep detailed results in the review report.

The package-owned Playwright/axe harness starts the real `pi-webui` server with the hermetic fake-Pi fixture. Provision the pinned engines once, then run the suite:

```bash
npx playwright install chromium
npm run test:browser
```

When developing a companion package from this workspace, register that package with Pi from its absolute local path (for example, `pi install /path/to/pi-extension-stats`) and reload the affected native Pi/Web UI tabs. Optional companions are resolved from Pi settings rather than the Web UI manifest.

## Optional companion packages

Installing `npm:@firstpick/pi-package-webui` installs the Web UI core only; optional companions are independently registered Pi packages. Web UI tabs load enabled resources resolved from normal Pi settings, while excluding the Web UI package itself from re-loading. Startup checks loaded Pi capabilities directly through RPC-visible commands, tools, themes, and live widget events. The side panel separately reports physical installation and Pi registration, plus enabled top-level resources. A companion already enabled through `~/.pi/agent/extensions`, `skills`, `prompts`, or `themes` is treated as locally available and is excluded from install batches; attempting to register its npm package is blocked because both paths would load the same resource twice. Legacy/hoisted package files without either a Pi settings entry or an enabled top-level resource remain installable so Pi can register them canonically.

Use a per-row **Install** or **Update** action for one package. **Install all** selects every missing/unregistered feature, while each section's **Install missing** selects only missing/unregistered features in that group; neither bulk action installs updates. A batch has one confirmation, runs sequentially, continues after failures, and keeps bounded diagnostics in each row and the activity log. The server automatically restarts an idle affected tab after full success; a busy tab is never interrupted and instead exposes one deferred **Restart tab** action. All browser install and migration actions are localhost-only and limited to the server allowlist.

You can install any published companion separately from a terminal with its exact unpinned Pi source, then reload Pi/Web UI tabs:

```bash
pi install npm:@firstpick/pi-extension-stats
```

Replace the package name with the companion listed below. Re-running the same `pi install npm:<package>` command is the supported update path. `@firstpick/pi-extension-aur-review` is not published yet; from the repository root, use `pi install ./pi-extension-aur-review` until its npm source becomes available.

Optional companions:

- `@firstpick/pi-package-natural-conversation` — standalone `/talk` Natural Conversation Mode package. Web UI does not import or load it directly; it detects the package through RPC-visible `/talk`, `/voice`, or `/conversation` commands and renders the optional shell only for tabs where those commands are available.
- `@firstpick/pi-extension-bang-command-autocomplete` — `!`/`!!` shell-command autocomplete. Native Pi TUI autocomplete still uses the companion provider; Web UI uses its own browser endpoint because RPC autocomplete providers do not reach the browser composer.
- `@firstpick/pi-extension-fish-user-bash` — fish/user-shell backend for `!`/`!!` user bash. Web UI emits Pi `user_bash` from the RPC helper so the companion can supply shell operations before default bash execution.
- `@firstpick/pi-extension-btw` — ephemeral `/btw` side-question command with a TUI overlay, Web UI live output widget, and Transfer Context action.
- `@firstpick/pi-extension-git-guided-workflow` — cross-surface `/git-guided-workflow` launcher plus native `/git-staged-msg`, `/git-branch-name`, and `/pr` generation; WebUI consumes its transient start request and keeps the browser renderer/server workflow local.
- `@firstpick/pi-extension-release-npm` — NPM publish menu and release widgets.
- `@firstpick/pi-extension-release-aur` — AUR publish menu and release widgets.
- `@firstpick/pi-extension-aur-review` — Deterministic manual repository/Git review with working-tree standalone snapshots, staged Guided Git snapshots, and a specialized browser card. For local installation, run `pi install ./pi-extension-aur-review` from the repository root; npm installation is valid only after publication.
- `@firstpick/pi-extension-workflows` — `/workflow` runtime with non-blocking Web UI subprocess-output widgets.
- `@firstpick/pi-extension-feature-system-prompt` — feature-request classification and routing, with lightweight/complex decisions shown in the Web UI composer.
- `@firstpick/pi-extension-safety-guard` — configurable guardrails for dangerous bash commands and protected file edits, with native `/safety-guard-setup` controls.
- `@firstpick/pi-extension-setup-skills` — sole owner of the TUI `/skills` setup command; WebUI keeps separate browser-native skill controls.
- `@firstpick/pi-extension-todo-progress` — todo-progress rendering.
- `@firstpick/pi-extension-tools` — sole owner of the TUI `/tools` active-tool manager; WebUI keeps separate browser-native tool controls.
- `@firstpick/pi-package-remote-webui` — `/remote` trusted-LAN QR helper plus the optional browser controls for opening/closing LAN access and Remote PIN auth.
- `@firstpick/pi-extension-git-footer-status` — richer extension-owned git/footer status, including the structured Web UI footer payload. The Claude Usage panel consumes its live Anthropic response-header snapshot when available and keeps the standalone Claude CLI endpoint as an explicit/fallback refresh path.
- `@firstpick/pi-extension-stats` — stats commands and status data.
- `@firstpick/pi-themes-bundle` — Web UI and Pi theme resources.

## Guided Git workflow

On a draft, `launchGuidedGitWorkflow` awaits `startActiveDraftThread` before checking the live command catalog. The browser tests in `tests/browser/guided-git-extension-command.spec.mjs` check that only the launcher is sent. The empty message field calls `runGitMessagePrompt` on Enter, preserving staged review and generation checks. `tests/browser/guided-git-fallback.spec.mjs` verifies the displayed profile and both dispatched attempts.

The preferred WebUI entry points resolve `/git-guided-workflow` from the originating tab's RPC command catalog and send that exact extension command through the normal prompt route with an explicit message. Explicit dispatch leaves the browser composer draft and attachments untouched. Admission checks the captured tab state and queue first: streaming, compaction, pending messages, and unavailable state are refused rather than routed through generic follow-up behavior. A bounded browser-local per-tab permit is granted before dispatch, so only the client that sent the command may consume the next live activation; other browser clients attached to the same Pi tab ignore the broadcast. The extension then emits the activation contract described below; WebUI starts its existing local renderer/server workflow for the trusted envelope tab. The Git workflow button ultimately runs local Git commands in that Pi tab's working directory and covers both empty/new projects and existing repositories.

The browser does not use a prompt-only launch or generation fallback. The full flow requires tab-local extension provenance for `/git-staged-msg`, `/git-branch-name`, and `/pr`; each action rechecks its exact command before dispatch. Server-side generation preflight independently reads the RPC command catalog, selects only `source: "extension"`, and dispatches the resolved duplicate-suffixed name when needed. A same-named prompt command is rejected rather than expanded.

Configured workflow startup reads saved preferences through `GET /api/git-workflow/preferences?includeModels=false`. This path deliberately avoids `get_available_models` on Pi's shared RPC control channel; startup does not need the model catalog. The setup dialog keeps using the full endpoint because it must display authenticated models and their supported reasoning levels.

Before first use, run `/git-workflow-setup` in Pi or choose **Common Pi Options → Guided Git Setup** in the browser. Select an exact authenticated primary `provider/modelId`, a supported reasoning effort, and the workflow defaults described below. You may also select a different authenticated fallback model and its separately supported effort, or keep **No fallback**. The browser preselects the active tab model when possible and preserves a valid configured fallback when setup is reopened, but saving is always explicit. Preferences are stored globally in the Pi Web UI settings file (normally `~/.pi/webui/settings.json`), not in browser storage.

For a new project, the browser flow can:

1. Run `git init` when the active cwd is not yet a repository.
2. Check for `README.md` and `.gitignore`.
3. Create and stage starter `README.md`/`.gitignore` files without overwriting existing files.
4. Create an initial commit.
5. Rename the branch to `main`.
6. Add a GitHub remote from a confirmed `owner/repo`.
7. Push the initialized branch when you confirm the remote target.

For an existing repository, the workflow can:

1. Show staged, unstaged, untracked, and fetched incoming changes.
2. Fast-forward pull fetched incoming commits when the repository is safely behind.
3. Review/select files, preserve a non-empty staged set, or explicitly opt into `git add .`.
4. Generate `/git-staged-msg` with the configured model, supported reasoning effort, language, and scope policy without changing the tab's active model or effort. Each request is correlated to its originating tab and a before-generation snapshot of both message files; the browser advances only when both non-empty files are fresh and stable for that exact generation.
5. Use the preferred generated short/long message, an explicit **Use file summary** suggestion such as `updated file.txt`, or a manual **Commit input** message.
6. Show an optional pre-commit verification reminder, then require explicit confirmation before push and PR delivery actions.

A push with no configured remote returns the validated Git root directory name to the browser. Publication asks only for `public` or `private` visibility and a final confirmation. The server ignores client-supplied repository names, derives the name again from the Git root, and runs `gh repo create <directory-name> --public|--private --source=. --remote=origin --push` from that root. The child process inherits the Web UI server's Git and GitHub CLI environment and configuration. Existing remotes still block this recovery path.

The saved setup includes:

- one required primary generation profile reused for commit messages, branch names, and PR descriptions, plus an optional different fallback profile with its own effort;
- English or German output, short or long default commit choice, and automatic/never/required Conventional Commit scope;
- review/select (recommended), preserve-staged, or explicit stage-all behavior;
- ask/current-branch/PR-worktree delivery highlighting; and
- optional pre-commit verification reminders.

If a configured model or effort is unavailable, setup saving fails closed. During generation, the server encodes the configured profile in a private base64url extension-command argument and invokes the native extension command. The extension validates and resolves that profile, then calls its provider independently without changing the parent tab's active model or reasoning effort. The accepted RPC response confirms only that Pi handled the command. The server treats a correlated `extension_error` event as the native command's terminal failure and checks for a fresh correlated artifact only when the command did not report one. If the artifact check fails immediately after the accepted response, the server allows a bounded 500 ms grace period for a separately delivered correlated `extension_error` before reporting the artifact failure. Only the native command's internal direct model/provider-generation failure classification may start the explicitly configured fallback profile once. Invalid generated output, a missing or stale artifact after a command with no reported error, and all non-provider failures remain terminal. It never chooses an unconfigured model. Request validation, staged-content checks, cancellation, Git failures, and Pi process exit/error do not trigger fallback; a dead Pi process cannot run another attempt. Footer and Guided Git pushes send the active tab's current `HEAD` to the same-named branch on the preferred remote and set that branch as the upstream instead of retaining a potentially mismatched upstream. Guided Git never force-pushes automatically. Git hooks and signing configuration continue to run normally.

After the message is generated, **Create PR** invokes the native branch command to generate `dev/COMMIT/staged-branch-name.txt`, lets you confirm or edit the `type/feature-name` branch, then switches with `git switch -c` before committing. In PR mode, choose **Commit short**, **Commit long**, or type a message and use **Commit input**, then **Push and Create PR** pushes the branch, invokes `/pr`, shows the generated `dev/PR/<encodeURIComponent(current-branch)>.md` description for editing/confirmation, and creates the pull request with `gh pr create`. Use **Manual branch** to skip model branch-name generation and type the branch directly.

Use the workflow process buttons to jump directly to **Initialize**, **Stage**, **Message**, **Commit**, **Push**, or PR steps when earlier work was already completed manually. Selecting **Message** lets you either run `/git-staged-msg` or type a commit message and use **Commit input** directly. Selecting **Commit** loads the current generated files from `dev/COMMIT/` before enabling the commit choices. Manual preview remains available for existing files, while an active generation uses bounded single-flight polling and the exact server generation ID so duplicate timers and reconnects cannot surface a stale artifact. A yellow dot means that process was selected or is available but its action has not completed in this workflow; green means the process action completed.

All three generation commands come from `@firstpick/pi-extension-git-guided-workflow`. Direct invocations call the active Pi model; WebUI invocations call the configured Guided Git model independently. Creating the PR also requires an authenticated GitHub CLI (`gh`). Review the generated commit message, branch name, remote URL, and PR description before committing, pushing, or creating a PR.

### Extension activation contract

`@firstpick/pi-extension-git-guided-workflow` owns the canonical V1 constants:

```text
status key: git-guided-workflow:webui-start
payload type: firstpick.pi-extension-git-guided-workflow.start
payload version: 1
action: start
```

The JSON payload is closed and contains exactly `type`, `version`, `action`, and a UUID-v4 `requestId`. It deliberately contains no tab ID, cwd, repository path, Git data, preferences, model data, or success claim. The `extension_ui_request.tabId` envelope supplied by the server is the only routing authority.

The extension sets the non-empty status and immediately clears it. `handleGuidedGitActivationRequest` intercepts the exact key before generic `statusEntries` storage in both active- and inactive-tab event paths. It ignores clears and every `replayed: true` request. `parseGuidedGitStartPayload` rejects text over 1 KiB, invalid JSON, arrays, extra fields, unknown type/version/action, and malformed request IDs. `createGuidedGitLaunchPermitController` bounds origin-client permits by tab count and a short lifetime; valid live activation consumes exactly one permit before request-ID admission. `createGuidedGitActivationController` keeps bounded per-tab request-ID history and folds distinct rapid requests through one per-tab in-flight start promise. Setup keeps that promise unresolved through Save or Cancel, routes model/preferences calls to the trusted envelope tab, and passes the same owner guard into the Save continuation. Reset, cwd/session restart, and tab close invalidate the owner and permit before stale asynchronous setup work can mutate browser workflow state.

This is intentionally at-most-once. A disconnected browser may miss the live request rather than receive a stale restart after reconnection. The extension has no acknowledgement channel and can report only that activation was requested. Neither side retries uncertain delivery automatically.

Visible browser entry points call `launchGuidedGitWorkflow`: the composer/mobile-proxied button, command palette, and in-panel Start another/Restart actions. The launcher resolves duplicate-suffixed RPC command names from `commandCatalogForTab(tabId)` and calls `sendPrompt` with an explicit command string, preserving draft and attachment state. The event consumer and successful setup callback call the local `startGitWorkflow` directly to avoid an activation loop.

Focused validation:

```bash
node tests/guided-git-activation.test.mjs
node tests/guided-git-activation-static.test.mjs
node tests/guided-git-activation-http.test.mjs
npx playwright test --project=chromium tests/browser/guided-git-extension-command.spec.mjs
```

### Fallback browser/runtime contract

The persisted `generation.fallback` object always contains `provider`, `modelId`, and `thinkingLevel`; an empty provider/model pair disables fallback. The Guided Git setup client sends the nested fallback object on every save, filters the selected primary out of fallback choices, and sends empty provider/model fields when **No fallback** is selected. Server-side validation remains authoritative for availability, profile equality, and supported effort.

`POST /api/git-workflow/generate` keeps `generation` as the effective profile and allocates one server generation ID for commit, branch, or PR text. The server resolves an RPC command with `source: "extension"`, selects the configured profile, encodes it with the public generation arguments in a private base64url command argument, sends the exact native slash command, and waits for that synchronous command response. The server does not send `set_model` or `set_thinking_level` RPC requests. The attempt succeeds only when the command also produces a fresh artifact relative to the captured baseline. If artifact verification fails, a bounded grace period gives the native `extension_error` event precedence when RPC stdout delivers it after the accepted command response. Only the native extension's stable internal direct model/provider-failure classification may start the configured fallback and return `fallbackUsed: true` with `primaryGeneration`; a successful RPC response without either a fresh artifact or correlated native error is terminal. Terminal dispatch errors include bounded correlation metadata.

Fallback lifecycle events start with `webui_git_workflow_generation_fallback_started` and carry the effective `generation`, `primaryGeneration`, `kind`, `tabId`, and `generationId`, plus a curated bounded `reason` or `error`; full provider diagnostics remain server-side. The server retains at most the start and terminal fallback events per tab and replays them on EventSource reconnect. One correlation ID and pre-primary artifact baseline remain authoritative across both attempts. Commit, branch, and PR reads require successful terminal artifact verification, so failed-primary output cannot become ready while fallback runs. The server owns reservation, cancellation state, and the two-attempt ceiling; the browser observes lifecycle state and never sends a retry. Primary and fallback requests leave the parent session's active model and effort unchanged. Validation failures, user aborts, Git command failures, and Pi process exit/error remain ordinary failures and never enter fallback dispatch.

## Open Issue bot

The **Open Issue** Control Deck action always keeps **Copy complete issue** available. Automated submission is intentionally disabled by default and sends no request unless a deployment supplies the public configuration below before `app.js` loads. These are public routing values only—never put a Cloudflare secret, OpenAI key, GitHub App credential, status capability, or repository-write token in this object.

```html
<script>
  window.__PI_WEBUI_ISSUE_BOT_CONFIG__ = Object.freeze({
    enabled: true,
    gatewayBaseUrl: "https://issue-intake.example.com",
    turnstileSiteKey: "public-turnstile-site-key",
    privateSecurityReportUrl: "https://github.com/OWNER/REPOSITORY/security/advisories/new"
  });
</script>
```

Replace the disabled object in the deployed `public/index.html`, or inject the same object in the hosting HTML before the package's default configuration block. The client accepts only an HTTPS gateway/base URL without credentials, query, or fragment; a syntactically invalid or incomplete configuration fails closed and leaves the button disabled. `turnstileSiteKey` and the private-report URL are public values. The configured intake must allow the exact WebUI `Origin`; do not use a wildcard CORS policy. If a Content Security Policy is present, permit `https://challenges.cloudflare.com` for the Turnstile script/frame requests as documented by Turnstile.

The dialog shows queued/checking/created/rejected/review/unavailable/unknown status in a persistent live region. It polls the capability endpoint with bounded exponential delays (initial server delay, capped at 10 seconds) for at most two minutes, then offers **Refresh status** rather than continuing in the background. Closing the dialog aborts Turnstile, admission, or polling. A created result must be a validated `https://github.com/<owner>/<repo>/issues/<number>` link and opens with `noopener noreferrer`. Sensitive-content outcomes show only the configured private-report destination; the wizard never echoes the submitted security text. Rejection, review, unavailable, unknown, and polling-timeout paths retain the copy fallback.

Keep this browser configuration disabled until the gateway's exact-origin CORS policy, Turnstile hostname/action checks, private reporting URL, staging canary, quotas, and both gateway kill-switch decisions have passed review. Browser enablement does not bypass `ISSUE_BOT_ADMISSION_ENABLED` or `ISSUE_BOT_CREATE_ENABLED`; production creation remains a separate operator approval.

## Mobile and PWA notes

- The mobile composer starts as a compact `Ask Pi…` input and grows as you type.
- The flagged phone experience is opt-in with `?mobileShell=v2`; use `?mobileShell=legacy` for the immediate rollback. It provides labelled **Chat**, **Sessions**, **Activity**, and **Project** destinations, plus a full-height **More** surface. Both legacy mobile navigation and **Sessions** in `mobileShell=v2` render the shared session shelves (top list, **Working**, and **Settled**) with touch actions for Pin, Unpin, Settle, Unsettle, Open/Resume, Rename, and Close; filtered group actions in `mobileShell=v2` target only visible matching rows, and selecting a subagent view switches to **Chat**. Sessions preserve the existing tab switch/draft/SSE behavior; Activity and Project reuse the existing blocker, workflow, file, Git, queue, and settings actions rather than creating mobile copies.
- **Essential** and **Detailed** in More only change phone presentation and progressive disclosures. They never truncate final answers, remove safety/scope/remote warnings, enable `compact-v1`, or change stored transcript/model output. The phone action sheet keeps attachments, queue, session actions, voice entry, and a tap-confirm Abort path available without nested menus.
- Continuity is browser-scoped: text drafts, the selected destination, and bounded attachment metadata survive reloads. Attachment bytes are never persisted; restored chips say **Reselect required**. A send that the server did not confirm is never replayed automatically and exposes only manual **Retry** (with the original request identity) or **Discard**.
- **Add Context** unifies Camera, Photos, Files, and Paste text over the existing attachment path. Camera/photo permissions remain browser-controlled and are requested only after the user chooses that source; Files and Paste text remain fallbacks.
- Browser notifications cover blockers, completion, and failure only while a Web UI client/service worker is active. They carry versioned opaque tab/run/blocker targets and reconcile server state before navigation. This is not Web Push after every client closes; Activity is the in-app fallback.
- Tablet adaptation is independently opt-in at 721–1050 CSS px with `?tabletShell=v2`; use `?tabletShell=legacy` to roll it back without changing the phone flag. It uses a destination rail, a bounded right inspector, pointer-aware targets, and full-screen files by default.
- Installable PWA support, blocked-tab browser notifications, and optional agent-done notifications require browser service-worker/notification support and usually require `localhost` or HTTPS. Install education is contextual and dismissible; browser/PWA use is never blocked.
- Plain `http://<LAN-IP>` can show the app, but some browsers disable PWA install and notifications there. None of these features changes the existing remote-access/authentication model.

## Network safety

- Default bind is localhost-only: `127.0.0.1:31415`.
- When `@firstpick/pi-package-remote-webui` is loaded and enabled, the side-panel **Remote WebUI** controls dispatch through `/remote`: opening rebinds the server to `0.0.0.0`, shows LAN URLs when available, and toggles to "Close for network".
- The optional **Remote PIN auth** toggle is off by default on first use. When enabled through `/remote auth on` or the Remote WebUI controls, the server saves that preference, generates a fresh random 4-digit PIN for each server start, shows it in the Remote WebUI controls and `/webui-status`, and requires it from non-local browser clients.
- Localhost clients stay frictionless and can toggle Remote PIN auth through the remote companion; changing the toggle persists the preference and disconnects existing event streams so remote clients must re-authenticate after enablement.
- `--host 0.0.0.0` also exposes the Web UI to the local network; pass `--remote-auth` to start with PIN auth already enabled.
- Any connected browser client with access (and the PIN, if enabled) can control Pi and run Web UI bash actions as the Web UI process user.
- Remote PIN auth is a simple trusted-LAN HTTP gate, not hardened multi-user authentication; do not expose it to untrusted networks.
- The Web UI update endpoint is restricted to localhost, because it runs package update commands.
- Treat Pi Web UI as a local companion, not a hardened multi-user web service.

## Troubleshooting

- **`/webui-start` is missing:** restart Pi after installing the package.
- **Wrong port or existing server:** use `/webui-status detailed`, or start on another port with `/webui-start --port 31500`.
- **Optional feature is disabled, missing, or unregistered:** check the side panel, use its Pi install action (or manually run the displayed `pi install npm:<package>` command), then run `/reload` in the active Pi tab.
- **Pi install/update fails:** copy the bounded row diagnostics and displayed Pi command. Run that command on the Web UI host to inspect full Pi/npm output and verify that the selected Pi executable can update user package settings.
- **Remote browser asks for a PIN:** read it from the optional **Remote WebUI** side-panel controls, `/webui-status`, `/remote status`, or the local Web UI server log. Disable the toggle from localhost to remove the PIN gate.
- **PWA install or notifications are unavailable:** use `localhost` or HTTPS; browser support varies on LAN HTTP URLs.

## Legacy native update workflow

The following diagram and command table document the retained legacy journal/runner code. New menu actions use the simpler package-update service described above and do not enter this flow. This diagram describes the former native-command update flow. Durable job discovery keeps the original target and receipts through reconnects; confirmed PATH Pi details remain separate from the active session runtime. The [compact workspace implementation record](docs/overhaul/implementation-record.md) records the current integration checks. Browser coverage includes target confirmation, partial/unknown outcomes, PWA recovery and reconnect continuity; it uses disposable state and simulated updates rather than installing packages.

```mermaid
flowchart TD
    Start([Choose Update Pi or Update Web UI]) --> Local{Localhost request?}
    Local -->|No| Refuse[Refuse update execution]
    Local -->|Yes| Discover[Check durable job history]
    Discover -->|Unsettled job or discovery error| Observe[Observe existing job or show recovery guidance<br/>Do not launch another update]
    Discover -->|No blocking job| Action{Which action?}

    Action -->|Pi| Pi[Verified PATH Pi only<br/>pi update]
    Action -->|Web UI| Web[Proven npm-global and Pi-user Web UI copies<br/>Global first, then user copy; deduplicate roots]
    Pi --> Eligible{Any eligible target?}
    Web --> Eligible
    Eligible -->|No| Manual[Show skipped targets and manual guidance<br/>No command runs]
    Eligible -->|Yes| Preview[Preview exact commands, roots and execution context<br/>Show active versus PATH versions and script warning]
    Preview --> Confirm{Confirm this plan?}
    Confirm -->|No| Cancel([No update])
    Confirm -->|Yes| Guard[Revalidate confirmed context<br/>Lock affected roots and block new affected work<br/>Require known affected work to be idle]
    Guard -->|Stale, busy, unsafe or known launch failure| Stop[No update command started<br/>Release any safely acquired fence and show reason]
    Guard -->|Ready| Launch[Start detached runner outside updated package roots<br/>Background PowerShell on Windows or Bash on Linux]

    Launch --> Command[Recheck target and driver identity<br/>Run the next fixed command]
    Command --> Evidence{Command completion proven?}
    Evidence -->|No or evidence lost| Unknown[Unknown: retain update fence<br/>No retry or automatic restart<br/>Manual host recovery required]
    Evidence -->|Yes| Receipt[Persist bounded output and command receipt<br/>Changed, unchanged or failed]
    Receipt --> More{Another target?}
    More -->|Yes, even after a known failure| Command
    More -->|No| Verify[Independently verify installed identity and health<br/>Also check changed active bundled Pi dependencies]
    Verify --> Active{Healthy changed active component?}
    Active -->|No| Done[Release fence and retain final result<br/>Success, partial, failed or unchanged]
    Active -->|Yes, even with another target's failure| Idle[Wait for affected work to be idle<br/>Keep the fence through restart]
    Idle --> Restart[Reload only affected managed Pi tabs<br/>Restart Web UI only when its active copy changed<br/>Preserve sessions; leave unrelated runtimes alone]
    Restart --> Restored{Expected runtime and sessions verified?}
    Restored -->|Yes| Done
    Restored -->|Uncertain or failed| Unknown

    Reconnect([Browser reload or reconnect]) -.-> Discover
    Launch -.->|Launch outcome uncertain| Unknown
    Verify -.->|Original finalizing owner lost| Unknown
    Observe -.->|Completion or ownership cannot be proven| Unknown

    classDef normal fill:#e8f1ff,stroke:#315d92,color:#142c48;
    classDef caution fill:#fff4d6,stroke:#9b6b12,color:#513a0b;
    classDef blocked fill:#fde8e8,stroke:#a63c3c,color:#651e1e;
    classDef finished fill:#e5f5ea,stroke:#37794b,color:#1b4729;
    class Preview,Guard,Launch,Command,Receipt,Verify,Idle,Restart normal;
    class Observe,Manual caution;
    class Refuse,Stop,Unknown blocked;
    class Done,Cancel finished;
```

### Commands and scope

These are readable command forms. Execution uses the preview's absolute, verified executable and driver, not a fresh shell PATH lookup.

| Action | Command | Scope |
| --- | --- | --- |
| Update Pi | `pi update` | Verified PATH Pi installation only. Initial automatic support is limited to proven Pi 0.87.1 semantics and ownership. |
| Update Web UI, npm-global | `npm -g update @firstpick/pi-package-webui` | Proven global npm prefix. |
| Update Web UI, Pi-user | `pi update --extension npm:@firstpick/pi-package-webui --no-approve` | Verified PATH Pi drives the configured user installation. Preserve its npm range or tag and agent directory; exclude project settings. |

- Project copies, exact pins, Git/local sources, linked or unproven installations, and unsupported command drivers receive skipped/manual guidance. There is no combined Pi/Web UI action or automatic optional-companion update.
- A known failure does not prevent the next independent Web UI target from being attempted after revalidation. Unknown completion stops the sequence and retains exclusion.
- Launch is not completion, and command exit is not health verification. An unchanged, failed or unverified active installation does not auto-restart. A Web UI dependency-only change can still require a verified active Pi reload.
- Reconnect observes the same durable job; it never replays commands. Server discovery, not browser storage, selects relevant jobs. If the original server owner dies before finalization, another instance does not take over automatically.
- Native lifecycle scripts run with existing configuration and without automatic elevation. Scripts are not sandboxed, dependencies may change, and bounded output redaction is not a guarantee that arbitrary script output contains no secrets.

### Legacy startup migration

Migration is a separate launcher decision, not a rollback stage in the native update job.

```mermaid
flowchart LR
    Boot[Start through updated launcher] --> Legacy{Legacy pointer present?}
    Legacy -->|No| Installed[Start installed Web UI]
    Legacy -->|Yes| Check{Installed candidate is compatible,<br/>equal or newer, and passes<br/>isolated startup and session restoration?}
    Check -->|Yes| Backup[Back up both pointer files<br/>Record migration; retain old pointers and runtimes]
    Backup --> Installed
    Check -->|No or interrupted| Fallback[Keep legacy launch path<br/>Show manual guidance]
```

The retired updater used exact-target staging, managed activation, and automatic rollback. Native package updates replace that flow and do not promise automatic rollback. Retaining legacy pointers and runtimes protects the migration fallback only.

Source references: [plan and launch](lib/update/native-jobs.mjs), [detached runner](bin/pi-webui-native-update-runner.mjs), [cross-process admission](lib/update/coordination.mjs), [job discovery](lib/update/discovery.mjs), [server verification and restart](bin/pi-webui.mjs), and [legacy migration](lib/update/migration.mjs). For user instructions, see [Pi and Web UI updates](TECHNICAL.md#pi-and-web-ui-updates).

## Session continuity

On `pagehide`, the top-level page saves its selection, split ID, blank workspace path, mobile navigation and scroll offsets in `sessionStorage`. Only a reload reads this snapshot. A fresh navigation still honors URL targets. The first complete tab catalog validates both IDs before the split frame mounts, and the composer remains disabled until initial thread or draft ownership resolves (including failed startup, Retry, zero tabs, and `--no-session`). Foreground reconciliation waits for that catalog so it cannot supersede the startup request. Sidebar restoration waits for the saved-session rows, and the first matching transcript refresh applies a paused scroll offset.

Desktop panes share the existing composer store in `localStorage`. Each document merges edits since its last successful save so a split frame unloading later cannot replace the other pane’s draft with an older copy. Run `npm run test:browser -- refresh-view.spec.mjs workspace-draft-selection.spec.mjs` to exercise reloads with live threads, drafts, split panes, pending startup and unavailable storage.

Restarting only the Web UI normally keeps managed Pi tabs, working directories, session files, and active work connected. A machine restart, power loss, supervisor failure, or explicit shutdown cannot preserve an in-progress model request; the saved transcript can still be reopened afterward.

## Settings and private data

Web UI settings are stored under `~/.pi/webui/` by default. Private runtime state, update records, authentication data, and supervisor details are not exposed to browsers. Do not delete private runtime files while managed tabs are still active.


### Session owners during the compact workspace migration

The browser uses flat native modules for session identity, composer state, attention reconciliation, EventSource lifetime and extension request queuing. Their adapter contract is in [Accepted session ownership](#accepted-session-ownership) below. HTTP/SSE shapes, supervisor ownership and settings storage are unchanged.

A captured tab context becomes stale when that tab replaces its session, as well as when the active tab changes. Replacement clears conversation projections, reconnects the single stream and schedules authoritative refresh. It preserves drafts, attachment objects and project editor buffers. Scoped GET deduplication cannot share a request across context generations. Extension responses continue to use the originating tab and request ID. Per-tab lifetime captures protect prompt preparation, completion and dialog responders across replacement without cancelling valid source-tab sends during navigation. Replacement retires old dialogs locally; successful sends release only their captured attachment objects.

The attention owner reconciles multiple idle tabs every ten seconds to discover later blockers. It forwards an AbortSignal through metadata fetches, limits each scheduled request to ten seconds, defers open group menus and backs off failures. Ordinary bootstrap and explicit user refreshes remain separate; their result serial protects against older responses. Authoritative tab mutation responses advance that serial as well, so an old poll cannot restore a closed tab or erase a newly created one.

Focused ownership checks are the `session-*.test.mjs`, `platform-event-stream.test.mjs` and `shell-action-adapter.test.mjs` tests. Browser adoption uses the opt-in `FAKE_PI_SESSION_OWNERSHIP=1` fixture; this is a test-only switch and makes no provider calls. The complete package check and separate Chromium tests remain integration gates.

### Accepted session ownership

| Owner | App contract |
| --- | --- |
| `session-context.mjs` | Activation and observed session identity invalidate captured asynchronous work. Same-tab replacement rebinds SSE and reconciles authoritative state; view navigation does neither. Legacy active-tab variables are read projections, assigned only from the owner. Scoped GET sharing includes activation generation. Per-tab lifetime captures separately guard sends and dialogs across replacement while allowing source-tab work to finish after ordinary navigation. |
| `session-composer-store.mjs` | Draft strings, attachment references and pending compaction belong to their tab. Existing persistence, sending, URL revocation and editor cleanup remain in adapters. Closing a tab cleans resources before dropping owner state. |
| `session-attention-scheduler.mjs` | One abortable scheduled metadata request: visible working 1.5s, multiple idle 10s, hidden 30s, open menus defer 600ms. Direct user/bootstrap refreshes retain their paths; request serials and authoritative mutation invalidation prevent older metadata from replacing newer results. |
| `platform-event-stream.mjs` | One EventSource with source/context checks and detached old callbacks. Parent retains parsing, replay validation, output-mode negotiation, transcript barriers and reconnect policy. |
| `session-extension-requests.mjs` | FIFO and deduplication use exact originating tab/request identity. Parent retains semantic dialog rendering, responses and explicit reset cancellation; moving views has no response side effects. Session replacement retires its old requests without sending cancellation into the replacement. |

## Compact control integration

`model-catalog-order.mjs` groups model catalog records without changing their identities or the saved scoped-model order. Only explicit `releaseDate` and `release_date` values establish chronology; invalid or absent dates use display-name/ID sorting. The grouped native selector retains origin-session guards and keyboard selection.

`settings-workspace.mjs` indexes configuration destinations and hosts canonical controls. Sampling, Agent models (`#subagentLaunchSlots`), and Codex speed reads on Settings entry must not mutate settings. `#subagentLaunchSlots` and `.sampling-parameters` use on-demand `canonicalViewHost` borrowing when `destination === "settings" && category === "resources"`, restoring cleanly to their Classic/Activity sections otherwise. Classic collapse state keeps `record.section.classList.contains("collapsed")` as the single source of truth; `setSidePanelSectionCollapsed()` only mirrors `hidden` onto `record.content` when `record.content.parentElement === record.section`, and unmount restores `hidden` from the current section class rather than a stale mount-time snapshot. On Compact exit, `renderFocusedShell()` runs `focusedShell.update({ enabled: false })` → `settingsWorkspace.update({ enabled: false })` → `reconcileControlDeckHosts()` so restored `.side-panel-version-row` and `[data-control-deck-shared-footer]` land in the active Classic deck. Reparented control-group CSS rules in `styles.css` use `:is(.side-panel-controls, :where(.settings-workspace) .control-group)` to preserve exact `(0, 1, 0)` prefix specificity.

Action target validation in `shell-actions.mjs` supports `scope: "draft-ok"` alongside `"session"`, `"project"`, `"tab"`, `"browser"`, and `"server"`, validating `generation`, `draftId`, and `cwd` for drafts (so same-folder draft switches invalidate stale actions) and threading explicit `{ tabId, cwd }` through `nativeCommandApi()` → `api()` → `scopedApiPath()`. Backend `setNativeSettingsData()` in `bin/pi-webui.mjs` supports draft stand-ins (`!tab?.rpc`) by flushing settings without attempting `restartTabRpc()` and returning `tab: null`. Native settings, Safety Guard Setup, Workflow Setup, Auth selector, and `saveSubagentLaunchSlotConfig()` / `reloadActiveTabForSubagentLaunchSlots()` guard async load/save continuations with dialog generations or request tokens plus target identity checks. Settings search enforces `mutatesOnInvoke: true` on state-changing actions (`conversation:tool-output`, `settings:show-controls`, `settings:reset-controls`) so search focuses their card button without mutating state, while read-first Setup dialogs open with `triggerButton` threaded for Escape focus return. Sampling, runner, summary and Git-footer dialogs retain their session/project target through asynchronous work. Footer context actions share the captured command target without requiring the Settings dialog to be open.

The compact composer permits vertical focus recovery in short windows and contains horizontal overflow within its action row. The minimized workflow pair occupies two action cells. `shell-navigation-resize.mjs` owns pointer capture, active-drag Escape handling and effective width bounds; only changed user widths are persisted. Viewport clamping must not overwrite the preferred width.

Coverage includes `composer-toolbar-polish.spec.mjs`, `settings-complete-home.spec.mjs`, `model-catalog-groups.spec.mjs` and `session-sidebar-resize.spec.mjs`. Run these with the package's Chromium browser configuration and isolated test state.

### Deferred workspace selection

Browser draft records retain optional `cwd` in the existing version-1 envelope. It is bounded to 4096 UTF-16 code units and rejects NUL; absent or empty values keep No Project behavior. The empty-screen workspace picker captures its originating draft identity, and first-send promotion captures cwd alongside text/revision. Selection cannot reassign a promoted draft or create a Pi child early.

The shared path-fast-pick and directory-creation routes allow absent tab context only when there are zero tabs and no explicit tab identifier. Explicit unknown identifiers still fail, and real-tab Natural Conversation guards retain their existing behavior. `tests/browser/workspace-draft-selection.spec.mjs` covers these route contracts and browser draft selection/promotion races.


### Thread start flow

The interface calls conversations threads. Code, element IDs, `/api/tabs` and storage keys retain the term tab for compatibility.

`public/workspace-choices.mjs` is the pure list builder for the New thread palette and the draft folder dropdown (`tests/workspace-choices.test.mjs`). `tests/browser/thread-start-flow.spec.mjs` covers palette and dropdown choices with zero `POST /api/tabs`, first-prompt creation in the chosen folder, a dropdown change during a pending first send, keyboard navigation and Branch worktree. `#newTabButton` keeps its ID for existing hooks; the old `+ Tab` menu items are gone.
