# OMP DOCX package contract

Port `pi-extension-docx` under the canonical OMP readiness plan. The parent owns integration and reviews. One implementation worker owns this package in an isolated worktree and may not delegate.

## Outcome and ownership

Make the existing DOCX tools and skill usable in OMP 19.2.1 while preserving Pi behavior and every document-protection gate. Verify an actual inspect, read, staged edit, diff, validate and save-as cycle against synthetic documents. A successful registration or dependency refusal alone does not establish readiness. Exercise actual page rendering through a supported headless renderer as well.

Own only `pi-extension-docx/**`, ignored `handoffs/omp/pi-extension-docx.md`, and ignored `reports/omp-readiness/screenshots/pi-extension-docx/`. Other packages, root plans, root lockfiles and shared dependencies are forbidden. Package-local lockfile updates are permitted when required by its manifest. Use the integrated pi-utils 0.3.3, raise the minimum to `^0.3.3`, and bump the package patch version. No new runtime dependencies, public tool names or policy redesign. An OMP-specific entry or small host adapter is allowed where verified API differences require it.

OMP's installed compatibility SDK exposes `withFileMutationQueue`; availability is established under `reports/omp-readiness/baseline/pending-sdk-exports/`. Verify its behavior at commit time instead of replacing the mutation queue with an uncoordinated write path. OMP's compiled executable is not a standalone Node runner. Audit extension renderers, subprocess launchers, cancellation, UI confirmation and registration metadata against the installed host. Preserve Pi imports and behavior on its own entry.

## Safety and behavior

- Inspection and focused reading leave the source unchanged. Read selectors and text must match independently generated fixture content, including cross-run text.
- Dry-run edits do not mutate source or destination. Applied edits create a private revision with exact source-hash and selector preconditions. Unsupported, ambiguous, signed, encrypted or active-content changes retain their existing fail-closed gates.
- Diff and validation independently describe the staged change. Save-as creates the requested output only after validation, rechecks source/destination/revision integrity, and preserves the source. Reopen the output independently and assert the exact expected text and untouched parts.
- Source overwrite requires a real native confirmation. Test refusal without UI, native No/cancel, Yes with recovery data, and source or destination drift. Forward host cancellation into pending dialogs and subprocesses; an aborted operation cannot be reported as an ordinary decline or successful commit.
- Preserve mutation queue and atomic replacement guarantees. Test overlapping fixture commit requests or the existing queue regression at the real host boundary when the host contract differs.
- Actual rendering must use a private conversion workspace with active content and link updates disabled. Never open a document editor window or fetch external document content. Retain the existing fidelity limitations and protection gates.

## Environment and checks

Run all builds, dependency installation, tests, packaging, agents and rendering through the host's resource limiter, with NVMe scratch and explicit allowlisted disposable HOME/XDG/workspaces. Do not read live credentials, sessions, configuration, documents or memory. Use a scripted loopback provider and synthetic DOCX fixtures only, with implicit local provider discovery disabled.

The host has Node 26, .NET 8 runtime and `/opt/onlyoffice/desktopeditors/converter/x2t`. Parent found no .NET SDK through the system `dotnet --list-sdks`; the package engine is not built in the integration tree. Check reusable local tool caches first. If needed, stage an official .NET 8 SDK under disposable NVMe tooling and build the existing engine there. This authorizes project-scoped development tooling and public package restore only, never a global installation or host configuration change. Generate any required ONLYOFFICE font cache headlessly in fixture state; do not launch its GUI or reuse live user configuration. If dependencies cannot be obtained safely, record the exact missing gate rather than replacing the real engine or renderer with a passing fake.

Run existing checks and suites, including meaningful engine/corpus checks supported by Linux, and the Pi mode checks. Add focused regressions for actual compatibility changes. Exercise the public tools through real OMP, not only the service class. Repeat meaningful Pi inspect/edit/commit behavior against its real host. List Windows/macOS or unavailable renderer variants as unexecuted without weakening their guards.

Inspect a real final-version archive outside the checkout, explicitly install its declared runtime dependencies in isolated state, and verify its resources and both host entries. Do not rely on ancestor node_modules. Run a meaningful OMP document operation from the extracted archive. Check declared minimum first-party exports, shipped guides and skill resources, Markdown links/fences/whitespace, and package scripts.

Capture and inspect actual OMP PTY screenshots showing tools operating on the fixture and native confirmation states. Preserve raw bytes, exact argv/cwd/environment/exit status, loopback requests, document input/output hashes, validation results, actual rendered page PNGs, and source/tree/archive/artifact hashes. A fabricated success card, model-compliance claim or source-code screenshot does not count.

Commit only package paths. The unique handoff must contain task identity, base/result revisions, changed files, exact checks and outcomes, failed attempts, omissions, evidence paths and integration notes. Stop and report if preserving advertised behavior needs a new dependency, cross-package change, storage migration or unapproved interface/security decision. Do not silently disable a tool to pass loading.
