# WebUI model scopes and issue #69

When Pi has no model scope, the footer offers no models. A user should be able to choose one before the first message and optionally save a reusable shortlist in WebUI.

Scope agreed with the maintainer: [P1 item 4](../../docs/planned/webui/native-parity/WEBUI_TUI_NATIVE_FEATURE_PLAN.md#p1--core-native-tui-parity), its feature card, [decisions 48–52](../../docs/webui/native-parity/WEBUI_TUI_NATIVE_FEATURE_GRILL_RESULTS.md) and [issue #69](https://github.com/Firstp1ck/pi-coding-agent-forge/issues/69). The parent plan remains active for unrelated items.

## Acceptance

1. A draft or live conversation with no configured scope opens a searchable, provider-grouped catalog immediately. Select once for that draft or thread without changing defaults or saving a list. Apply the draft selection before the first prompt, keeping the prompt on failure.
2. Preserve the compact scoped picker, advanced provider layout and existing saved order. Distinguish unmatched patterns (offer Browse all and edit), failed loads (retry), loading and no available models. Clear stale state across drafts, workspaces and live tabs.
3. Resolve scope consistently on the server for drafts, tabs and WebUI cycling. Use Pi pattern semantics including wildcard, colon IDs and effort suffixes, with launch arguments ahead of project and global settings. Keep Ctrl/Cmd+P and Shift+Ctrl/Cmd+P in the composer, and retain touch alternatives.
4. Open the same editor via /scoped-models, Settings under Models and resources, and a non-blocking action in the picker. Support keyboard and touch, searchable provider groups, individual and provider selection, enable all, clear selection, reorder and Save including Ctrl/Cmd+S. Closing without saving leaves settings unchanged.
5. Show the effective source and explicit Global/Project target, initially the effective saved layer or Project for a workspace with no scope. Persist ordered provider/model IDs to Pi enabledModels. Offer advanced pattern editing and require confirmation before replacing patterns with explicit IDs. Preserve unavailable entries unless deliberately removed.
6. Keep unrelated settings, handle malformed data and concurrent edits without clobbering, and bind requests to the intended workspace. Refresh affected WebUI lists and cycling after save. Document when Pi reads settings on session creation and respect overrides. Do not change defaults, restart running processes or assume an RPC setter.
7. Include focused regression tests for the model list, persistence, recovery, ordering, cycling, draft selection and browser behavior. Update the three documentation layers and parity status. Check the Pi dependency floor and asset cache updates.
8. Run package checks and contributor readiness, check documentation and exercise desktop/mobile workflows with isolated data. Review the integrated wave and PR, record findings and verification, leave the PR unmerged.

## Execution

One complex feature spanning persistent settings, API and browser behavior. Review for settings consistency, concurrency, draft isolation and mobile UX. Keep all test changes in temporary agent and workspace directories.

## Problems

None recorded yet.

## Confirmed choices and review

9. Project Use all models writes an explicit empty array to override Global. Inherit global removes the project key. Global Use all removes its key. Clear selection is an editing action, never silently save an empty selection as all.
10. No Project permits explicit Global saves only. Show --models as active while allowing saved changes for future launches.
11. Apply decision 47 for atomic saves with up to three timestamped backups per file. Avoid unrelated project files and stale concurrent overwrites.

Neon plan review accepted 1 (shared resolver and reset), 2 (guarded settings writes and explicit cycle order), 3 (existing route guards, real backend directory and target checks), 4 (stable searchable dialog outside footer renders), 5 (invalidate caches and test regressions). Preserve existing presentation order independently of Pi cycle order. Defer speculative row windowing from 6 until measured, verify large catalog search. No generic settings redesign or OMP settings writes.
