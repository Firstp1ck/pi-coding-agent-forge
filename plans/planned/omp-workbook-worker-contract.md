# OMP workbook package contract

Port `pi-extension-workbook` under the canonical OMP readiness plan. One isolated implementation worker owns the package; the parent owns integration and review. No child delegation.

## Outcome and ownership

Preserve all eight workbook tools, the skill, setup commands, Pi behavior, source/destination integrity guards and VBA consent policy. Add OMP-specific entry or narrowly scoped adaptation only where actual host differences require it. Real workbook operations through OMP, including safe edits and range rendering, are required; registration alone is insufficient.

Own only `pi-extension-workbook/**`, ignored `handoffs/omp/pi-extension-workbook.md`, and ignored `reports/omp-readiness/screenshots/pi-extension-workbook/`. Other packages, shared plans, root docs and root lockfiles are forbidden. Existing package-local lockfiles may be updated for manifest changes. Use the integrated pi-utils0.3.3, raise its minimum to `^0.3.3`, bump the package patch version, and ship both host entries and all referenced guides/resources. No new runtime dependency or storage migration.

OMP's installed compatibility SDK exposes `withFileMutationQueue`; verify actual commit behavior instead of dropping the queue. Its compiled executable is not a standalone Node runner. The package's ordinary range previews use its OOXML PNG renderer, so Linux verification need not invent an Excel or LibreOffice rendering backend. Preserve native Excel and VBA platform guards.

## Required behavior

- Through actual OMP tools, inspect a synthetic XLSX with known values, formulas, formats and a merged range. Read exact fixture cells, render a focused PNG preview, and independently check expected image dimensions or pixels and cell values.
- Dry-run an edit and prove no source/destination mutation. Commit to a new output with the current hash, diff, validate, reopen independently, and assert exact changed cells and preservation of unaffected OOXML parts. Distinguish literal and formula edits and retain protected-content gates.
- Verify source and destination drift, output-exists refusal, malformed or unsupported operations, cancellation, and the mutation queue using controlled fixture operations. Rejected operations cannot publish partial output or silently overwrite newer data.
- An in-place overwrite retains its explicit hash and recovery-copy contract. Preserve macro bytes during ordinary XLSM edits. Never execute macros, refresh links or data connections, or change Trust Center/registry/certificate settings.
- VBA remains Windows desktop Excel only. On Linux, actual OMP must truthfully report that native capability unavailable while the existing simulated authorization/backend suite preserves consent, signature removal, timeouts and output integrity. Do not claim a real Excel run from a fake backend.
- Preserve persistent permission precedence and storage compatibility. Use an explicit isolated agent directory for all permission tests. Confirmed persistent settings remain shared Pi settings unless an existing explicit override says otherwise; do not silently migrate them to OMP. Document this consequence for users.
- Dialog and subprocess operations receive cancellation and must settle without unattended UI. Source-level or mocked confirmation tests supplement actual native host checks, rather than replacing them.

## Verification and handoff

Run existing checks, unit/security/VBA authorization tests and Linux-capable corpus cases through the host's resource limiter. Use NVMe TMPDIR, disposable allowlisted HOME/XDG/workspaces, isolated agent settings and synthetic files only. No live auth/sessions/configuration/documents, external inference, foreground windows, push, publish or CI. Scripted loopback model responses may request fixture tools; disable implicit local provider discovery.

Repeat meaningful actual Pi inspect/read/render/edit/diff/validate behavior. Test actual OMP operations from a real final-version archive outside the checkout with explicit declared dependencies, without accidental ancestor node_modules. Check minimum first-party exports, archive bytes/resources/guides and Markdown links/fences/whitespace. Keep Windows/macOS and real Excel limits explicit.

Capture and inspect actual OMP PTY screenshots of workbook operation results and any native permission states that Linux can exercise. Retain raw terminal bytes, actual rendered range PNGs, exact argv/cwd/environment/status, provider request bodies, input/output hashes, source/tree/archive/artifact digests, assertions and failed attempts. No fabricated success cards or model-compliance claims.

Commit only package files. Return task identity, base/result revisions, exact changed paths, checks and outcomes, errors/omissions, evidence paths and integration notes in the unique ignored handoff. Stop and report if required behavior needs a new dependency, broader ownership, policy change or unsafe native platform substitution. Do not disable a tool to obtain a clean load.
