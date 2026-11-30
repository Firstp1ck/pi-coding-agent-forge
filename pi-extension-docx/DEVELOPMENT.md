# Development guide: Docx for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Development

```bash
npm run check
npm test
npm run test:engine
npm run test:corpus
npm run test:pi-modes
npm run pack:dry
```

See [ADR](docs/ADR-001-DOCX-ENGINES.md), [threat model](docs/THREAT-MODEL.md), and [`pi.artifact/v1`](docs/ARTIFACT-PROTOCOL.md).

## Additional implementation details

- `docx_inspect` — properties, stories, outline, features, package manifest, security, engines, capabilities.
- `docx_read` — bounded story/selector/search reads; text search spans OOXML run boundaries.
- `docx_render` — isolated ONLYOFFICE (preferred) or LibreOffice PDF export and selected LiteParse PNG pages.
- `docx_edit` — dry-run or create a private staged revision; never writes a destination.
- `docx_diff` — semantic formatting and OOXML-part comparison.
- `docx_validate` — package, schema, reopen, preservation, and optional render gates.
- `docx_commit` — queued hash-checked save-as or explicitly confirmed source overwrite.

## Preserved advanced implementation details

Fail-closed DOCX tools for Pi agents. The package separates semantic/package inspection, Open XML SDK mutation, isolated office-suite rendering, and durable commit so unsupported content cannot be silently lost.

## Tools

Run `/docx-doctor` to inspect sidecar, .NET, ONLYOFFICE/LibreOffice, LiteParse, platform, and workspace status.

## Setup

Node 24+ is required. Build the source sidecar with a .NET 8 SDK:

```bash
dotnet build engine/DocxEngine.sln -c Release
```

At runtime the extension checks `PI_DOCX_ENGINE_PATH`, `engine/publish`, then the local Release DLL. Rendering defaults to `PI_DOCX_RENDERER=auto`, preferring a local ONLYOFFICE Desktop Editors `x2t` converter and falling back to LibreOffice. Set `PI_DOCX_RENDERER=onlyoffice|libreoffice`, `ONLYOFFICE_X2T_PATH`, `ONLYOFFICE_ALL_FONTS_PATH`, or `LIBREOFFICE_PATH` to override discovery. Launch ONLYOFFICE Desktop Editors once if its per-user font cache has not yet been generated. No install script downloads executables.

## Safe workflow

1. Inspect and retain `sourceSha256`.
2. Read focused blocks and render when layout matters.
3. Call `docx_edit` with `dryRun: true` and exact selectors/preconditions.
4. Call it again with `dryRun: false` and `expectedSourceSha256` to stage.
5. Diff and validate the staged path against the source.
6. Commit to a new `.docx`. Source overwrite additionally needs `inPlace: true`, `overwrite: true`, the source hash, interactive TUI/RPC confirmation, atomic replacement, and a recovery copy.

## Selectors

Supported selector kinds are `paragraphId`, `path`, `text`, `bookmark`, `contentControl`, `tableCell`, and `tableRow`. Prefer returned paragraph IDs and hashes. Structural paths are one-based. Text selectors should include occurrence/count preconditions. Page numbers are render metadata and are never sole edit selectors.

## P1 operations

`replaceText`, `insertParagraph`, `deleteParagraph`, `setTableCellText`, guarded `insertTableRow`/`deleteTableRow`, `setCharacterFormatting`, `setParagraphFormatting`, `setHyperlink`, `removeHyperlink`, and `setCoreProperties`.

Merged target rows refuse structural edits. Hyperlink insertion requires selected text to occupy one complete run. Signed or active-content documents refuse mutation. See [preservation matrix](docs/PRESERVATION-MATRIX.md).

## Structured errors

Stable codes include `SOURCE_CHANGED`, `DESTINATION_CHANGED`, `DESTINATION_EXISTS`, `UNSUPPORTED_FEATURE`, `LOSSY_OPERATION`, `SIGNED_DOCUMENT`, `ACTIVE_CONTENT_BLOCKED`, `INVALID_PACKAGE`, `VALIDATION_FAILED`, `RENDER_FAILED`, `DEPENDENCY_MISSING`, `ENCRYPTED_PACKAGE`, `LIMIT_EXCEEDED`, selector/revision errors, `CANCELLED`, `PROTOCOL_ERROR`, and `TIMEOUT`.

## Rendering fidelity

ONLYOFFICE and LibreOffice previews are not claimed pixel-identical to Word. The selected engine, export settings, DPI, isolation settings, discovered PDF fonts, and fidelity warnings are returned. ONLYOFFICE runs `x2t` from its installation directory with generated task XML, a private input copy, private HOME/temp directories, and a private snapshot of its font metadata. Macro/active-content packages and non-hyperlink external relationships are rejected before either renderer starts. Rendering never supplies edited DOCX bytes.

## Host adapters and regression gates

`index.ts` retains Pi exports and its `Text` renderers. `omp.ts` returns native OMP row renderers and uses the installed compatibility SDK's `withFileMutationQueue`. Shared registration is in `src/extension.ts`; it never imports the legacy TUI, including through type-only imports, because OMP scans that dependency graph. Pure utilities use the `paths` and `process` subpaths so they do not load Pi UI modules. No global API shim is installed.

OMP uses `concurrency: "exclusive"` for commit, while Pi retains sequential execution. Source overwrite forwards the tool signal to native confirmation and checks cancellation before interpreting a decline. Commit rechecks cancellation after validation and before durable replacement. Engine and renderer processes already use bounded, cancellable process groups. No package source invokes `process.execPath` as a JavaScript runner; the LiteParse native binding was exercised inside compiled OMP directly.

The synthetic schema-valid fixture option omits the Office 2010 paragraph attribute and supplies the required table properties/grid so the default Open XML validator accepts the lifecycle fixture. The original intake fixtures remain available for policy and parser tests. The engine's invalid multi-declarator `var` statements and missing nullable document checks were corrected without disabling compiler warnings. Its tests explicitly import xUnit and Open XML types.

Use `PI_DOCX_ENGINE_PATH` for an external build output when testing a packed package. The archive intentionally ships source and project files rather than platform binaries, intermediate build files, or test results. It includes both host entries, all guide layers, and the skill.

`@firstpick/pi-utils` 0.3.3 is the minimum supported first-party version. It is currently integrated locally and must be published before this consumer can be released. Local verification installs its packed archive explicitly. The package lock records the repository-local utility source for contributor setup; this is not a registry publication claim.

OMP readiness evidence uses an isolated HOME, XDG paths, `TMPDIR`, synthetic DOCX files, and a scripted loopback provider. It covers every public tool, native confirmation/refusal, integrity checks, real rendering, and independent output reopening. Provider-driven checks establish deterministic tool behavior, not external-model compliance. Run the source suites with an available engine and fonts so the renderer test does not skip.
