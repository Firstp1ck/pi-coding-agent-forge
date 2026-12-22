# OMP Notes package contract

One isolated implementation worker owns `pi-extension-notes/**`, ignored `handoffs/omp/pi-extension-notes.md` and ignored `reports/omp-readiness/screenshots/pi-extension-notes/`. The parent owns shared plans, integration and Neon/Sol reviews. No children or other-package writes. Read the current integration and compatibility contracts before starting.

## Existing behavior to preserve

Preserve Pi commands, four tool names, note/index format, fuzzy lookup, generated titles, explicit deletion intent, configured note directory and opt-in rule-note classification/injection. The default notes and global environment file are deliberately shared Pi user storage. Do not silently move user data into OMP's agent directory. `PI_NOTES_DIR` remains the notes-only override. Document that OMP 19.2.1 also interprets `PI_CODING_AGENT_DIR` as its full host agent directory, so it does not isolate only this package's files.

A narrow OMP entry, renderer or host capability injection is permitted when an actual host difference requires it. OMP uses native rows and input/dialog APIs, without importing removed Pi TUI classes. Preserve the Pi entry and public result fields. Raise touched utility imports to the verified local minimum `^0.3.3`, patch-bump and ship all guides and host entries. No new runtime dependency, storage migration, note-policy redesign or other-package changes.

The current prompt hook concatenates a string. OMP's hook receives an array of system-prompt blocks. Preserve each native block byte-for-byte and append rule guidance separately; Pi retains its string behavior. Inspect the actual loopback provider request for opt-in rules enabled and disabled, missing/empty rules and an unrelated ordinary note. Do not copy personal memory or rules into fixtures. Keep the existing rule classification and limit, and do not claim that prompt delivery proves model compliance.

## Actual boundary verification

Use a private notes directory, global environment file and disposable HOME/XDG/agent/workspaces for every fixture. Specify independent expected note bytes, index entries and results, then exercise create/list/read/content update/title rename/delete through real OMP and Pi. Test empty and missing queries, fuzzy lookup, duplicate title handling, private restart persistence and explicit no-confirm refusal. Inspect both stored index and Markdown bytes instead of trusting the tool's own result alone.

Exercise native command selectors, setup/status and rule toggle persistence. Use a private PATH editor fixture that records argv and edits only its supplied scratch file to check external-editor create/edit/cancel behavior. No actual foreground editor or browser may open. If an essential editor capability cannot be supported with a documented native API, stop and report the boundary before replacing the feature with a weaker path.

OMP mutation tools must have appropriate exclusive scheduling so parallel calls cannot interleave shared index changes or queue stale deletion approvals. Verify real parallel-call ordering and native confirmation Yes, No/Escape, abort/deadline with unchanged bytes on refusal. Pass cancellation through native dialogs and recheck it before mutation. Noninteractive calls retain the existing explicit-intent rules and must not hang waiting for UI. Existing Pi semantics stay intact; record pre-existing weaknesses separately from introduced defects and escalate material changes.

Run existing package checks where present, meaningful regressions for changes, native source/archive tool lifecycles, final dry-run and actual archive byte checks, all required resources and Markdown layers/links/fences/whitespace. No test suite exists in the baseline manifest; do not invent a passing baseline suite. Use independent stored-byte assertions for any added lifecycle tests.

## Evidence and limits

Every build/test/install/pack/fixture host/editor/render command runs through the host's resource limiter before an allowlisted private environment, with NVMe TMPDIR and `PYTHONDONTWRITEBYTECODE=1`. Disable implicit providers. No live note/memory/config/auth/session access, real inference, foreground windows, system/global changes, push, publishing or CI. The worker itself stays outside the build slice.

Capture and inspect meaningful genuine OMP PTY PNGs of actual create/read/update and refused deletion or rule configuration states. Retain complete raw PTY, provider requests/results, exact commands/cwd/environment/status, original protected policy hashes, current source/tree/archive/artifact hashes and every failed attempt. Archive outside the checkout. Commit package paths only. Return the unique handoff with task/base/result, exact files, all executed checks/statuses, omissions, residual limits and integration steps. Stop on unsupported essential host capability or broader storage, authorization, security or ownership decisions.
