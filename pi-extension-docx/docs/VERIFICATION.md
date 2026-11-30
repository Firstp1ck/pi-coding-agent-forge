# Verification evidence

Updated: 2026-11-28

## OMP readiness verification

Linux verification with Node 26.13.1, Pi 1.6.0, OMP 19.2.1, and a disposable official .NET 8.0.428 SDK passes:

- All 23 package tests, with the real ONLYOFFICE render enabled and no skips.
- All four engine tests, TypeScript/package checks, the seven-case corpus plus feature matrix, Pi mode harnesses, and packaging checks.
- Actual Pi and OMP inspect/read/dry-run/stage/diff/validate/render/save-as/reopen lifecycles, including extracted archives with explicitly installed runtime dependencies.
- Independent ZIP/XML assertions for the exact cross-run text replacement, unchanged source, and unchanged non-document parts.
- Native overwrite Yes, No, Escape, no-UI refusal, and OMP deadline cancellation. Yes retains an exact recovery copy.
- Actual OMP refusals for signed, active, encrypted, ambiguous, and source/destination-drift fixtures.
- Overlapping commits under the installed native mutation queue, with one success and one existing-destination refusal.
- Owned-process cancellation using clearly marked hanging engine/renderer fault fixtures. Normal lifecycle checks use the real engine and renderer.
- Complete archive skill delivery, source/archive byte equality, local utility minimum 0.3.3, guide links/fences, whitespace, and a lockfile consistency dry-run.

Actual PTY bytes, screenshots, provider requests, environment/command/status records, input/output hashes, SDK/archive hashes, and failure evidence are retained under the repository readiness evidence directory for this package. No external inference, real documents, live agent state, publication, or desktop windows were used.

The new utility version remains unpublished. The engine build is external, selected through `PI_DOCX_ENGINE_PATH`; the archive ships source. Existing engine test nullable warnings remain, while production compiler warnings still fail the build.

## Historical July 2026 verification

### Checks recorded in July

- `npm run check`: TypeScript compilation, extension/package structure, seven tool registrations, mutation-queue guard, and skill checks pass.
- `npm test`: unit/integration suite passes, including bounded OOXML intake, semantic/package diff, output limits/privacy, transactions, rendering policy, and a real ONLYOFFICE render when available.
- `npm run test:corpus`: seven bounded policy cases plus the synthetic feature-inventory matrix pass.
- `npm run test:pi-modes`: registration and non-interactive overwrite refusal pass in the print/JSON harness; the harness explicitly does not claim real TUI/RPC coverage.
- `npm run pack:dry`: the npm tarball includes the extension, docs/notices, skill, TypeScript backends, and .NET source project.
- `npm --prefix ../pi-package-webui run check`: all WebUI static/HTTP harness files pass, including document artifact registration, tab confinement, path stripping, manifests, pages, downloads, and byte ranges.
- `git diff --check -- pi-extension-docx pi-package-webui docs/planned/docx-agent/PLAN.md`: passes.

### ONLYOFFICE renderer evidence recorded in July

Host package `onlyoffice-bin` 9.4.0-1 provides `/opt/onlyoffice/desktopeditors/converter/x2t`. Its generated per-user `AllFonts.js` and `font_selection.bin` are copied into a private render workspace. A controlled macro-free DOCX was converted through generated task XML to PDF, then checked for:

- successful zero exit;
- valid `%PDF-` output with one page;
- expected extracted text;
- embedded/subset Liberation Sans reported by `pdffonts`;
- a valid LiteParse/PDFium PNG page;
- `pi.artifact/v1` creation;
- private input, HOME, temp, font-metadata, PDF, and PNG paths.

Automatic renderer selection now prefers ONLYOFFICE and retains LibreOffice only as an optional fallback. `PI_DOCX_RENDERER=onlyoffice|libreoffice|auto` can pin selection.

### Gates open in July

- The host has .NET runtimes but no .NET SDK. The Open XML sidecar has not been compiled or executed here, so native mutation, `OpenXmlValidator`, no-op SDK round trips, and production validation remain blocked.
- Node is v22.23.1 while this package declares Node 24+; local `tsx` tests pass but the supported Node floor is not verified on this host.
- Real TUI/RPC sessions, controlled renderer network-sentinel tests, broad real-document corpus checks, and interactive Microsoft Word repair-prompt validation remain external.
- LibreOffice is absent. No LibreOffice interoperability claim is made from this host evidence.

## Remaining verification limits

The November checks close the synthetic mutation, schema-validation, supported-Node, and native TUI gaps listed in the historical record. Windows/macOS, LibreOffice interoperability, broad real-document corpus checks, controlled network-sentinel rendering, Microsoft Word repair prompts, and Pi RPC/WebUI interaction remain unverified. Earlier WebUI package checks were not repeated in this package-owned change.
