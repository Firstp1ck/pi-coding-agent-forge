# OMP side-question package contract

This contract implements the canonical OMP readiness plan for `pi-extension-btw` only. The parent owns integration and review. The implementation worker may not delegate.

## Outcome and boundaries

Preserve Pi's existing `/btw`, `/btw-status`, `/btw-transfer`, overlay and WebUI behavior. Add an explicit OMP entry only where actual host differences require it. OMP's native `/btw` must keep working. Confirm command dispatch in a real session, then use `/firstpick-btw` for this package's OMP side thread, with matching `firstpick-btw-status` and `firstpick-btw-transfer` commands. Explain the names in the user guides. Do not replace the native command or change original side-question, status or transfer policies.

Own only `pi-extension-btw/**`, ignored `handoffs/omp/pi-extension-btw.md`, and ignored `reports/omp-readiness/screenshots/pi-extension-btw/` in the assigned isolated worktree. Root plans, shared packages and lockfiles are forbidden. Add no runtime dependency. Raise `@firstpick/pi-utils` to the integrated current minimum `^0.3.3` and bump this package's patch version. Include every runtime entry and referenced guide in its archive. Utility 0.3.3 is not yet published; record publication order without publishing anything.

The installed OMP 19.2.1 exports `buildSessionContext` and `convertToLlm` through both legacy and native coding-agent imports. Availability is verified in `reports/omp-readiness/baseline/pending-sdk-exports/`; semantic compatibility still needs package checks. Preserve Pi host imports on its entry. Adapt OMP UI, streaming, authentication lookup and system-prompt shape only where actual runtime evidence shows a mismatch. Reuse the package's side-thread owner and queue rather than creating two divergent policies.

## Required behavior

- The first side question snapshots the active main-session branch. Follow-ups see completed prior side turns and keep that initial snapshot. Main transcript content changes only after explicit transfer.
- Concurrent follow-ups remain serialized. A closed overlay or session shutdown aborts active work and prevents queued side requests from starting. Cancellation or provider errors must not commit a partial answer as a completed side turn.
- Status requests take a fresh active-branch snapshot every time, independent of the persistent side thread. Preserve the user-facing status label and no-invented-progress instruction.
- Side and transfer-summary requests have no tools. Preserve selected-model/authentication behavior without exposing credentials. Keep host system content in the shape accepted by the actual stream API.
- Explicit full and summary transfers reach the main session through the host's supported message path. Verify idle delivery and delivery during a controlled active turn. A read-only side request must not silently become a main-session model turn.
- Keep Pi WebUI payload names and behavior stable. Verify OMP native TUI behavior here. If OMP RPC needs browser-specific support owned by another package, record the exact integration dependency and stop before making cross-package changes or claiming that browser path works.

## Verification and delivery

Run checks through the host's resource limiter with NVMe scratch, an allowlisted environment, disposable HOME/XDG/workspaces and synthetic session transcripts. Use a scripted loopback provider only, with implicit local provider discovery disabled in fixture settings. No live configuration, auth, sessions, memory or inference; no foreground windows, push, publish or CI.

Run existing suites before and after the port. Use independent synthetic transcript markers and retained provider request bodies to verify snapshot boundaries, fresh status, serialized follow-ups, tool absence, cancellation and transfers. Check actual native command dispatch, real OMP overlay streaming, scrolling and dismissal, and a missing-model or controlled provider-failure path. Repeat meaningful Pi behavior through its actual host, not only registration or text assertions.

Inspect a real final-version npm archive outside the checkout, with no accidental ancestor dependency resolution. Verify all required entries and guides, source-byte parity, minimum first-party imports and clean Markdown links/fences/whitespace. Exercise a meaningful side-question flow from the archive.

Capture and inspect real OMP PTY PNGs showing the overlay and resulting transfer or status state. Keep raw bytes, exact argv/cwd/environment/exit status, provider bodies, fixture expectations, source/tree hashes and artifact digests. Use the existing pinned xterm6 renderer and headless Chromium; screenshots of summaries or source code do not count. Record failures and corrected harness assumptions.

Commit only package changes. Return task identity, base/result revisions, changed paths, exact checks and outcomes, evidence paths, omissions, limitations and integration notes in the unique handoff. Stop and report if a required API is absent, a safe substitute changes advertised behavior, broader ownership is necessary, or a new dependency or storage migration would be needed. Do not hide a missing behavior behind a successful load check.
