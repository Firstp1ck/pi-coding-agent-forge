# DOCX extension implementation status

Updated: 2026-11-28
Release posture: preview; fail closed where host evidence is absent

The package implements the P0/P1 code path: seven strict tools, bounded OOXML intake/manifests, semantic stories/selectors, a versioned Open XML SDK sidecar, staged revisions, diff/validation/commit gates, isolated ONLYOFFICE-preferred rendering with LibreOffice fallback, the artifact contract, direct built-in write guards, documentation, and synthetic tests. The WebUI also implements root-confined, tab/session-bound artifact registration and a generic document viewer.

This file is evidence context only. `docs/planned/docx-agent/PLAN.md` remains the canonical tracker.

Historical July evidence: ONLYOFFICE Desktop Editors 9.4.0 `x2t` successfully converted a controlled synthetic DOCX to a valid one-page PDF; text/font extraction and LiteParse PNG rendering passed through `DocumentService`. At that time, no .NET SDK was available, so sidecar compilation/tests and production mutation/schema-validation were blocked. Controlled Microsoft Word repair-prompt checks, LibreOffice interoperability where claimed, broad real-document corpus gates, and real interactive Pi mode sessions remain external and must not be marked complete merely because harnesses exist.

## November OMP readiness

The same seven tools now work through an OMP-specific entry with native row rendering and a shared implementation. Pi retains its original entry and exports. A disposable official .NET 8 SDK builds the corrected engine, and all four engine tests pass. Actual Pi and OMP synthetic lifecycles exercise staging, schema validation, rendering, queued save-as, output reopening, and source overwrite confirmation. Cancellation and preservation guards remain enforced.

The final archive includes both host entries, skill resources, guide layers, and engine source, with explicitly installed runtime dependencies. `@firstpick/pi-utils` 0.3.3 must be published before releasing this consumer. See [verification evidence](VERIFICATION.md) for the checks and remaining platform, corpus, Word, RPC, and WebUI limits. The repository-wide OMP plan and independent reviews remain owned by the parent integration task.
