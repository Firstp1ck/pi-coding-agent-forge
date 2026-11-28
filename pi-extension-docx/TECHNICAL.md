# Technical reference: DOCX for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Requirements

- Node.js 24 or newer
- .NET 8 runtime and a matching built document engine. Building the engine requires the .NET 8 SDK.
- ONLYOFFICE Desktop Editors or LibreOffice for visual rendering

Configure `PI_DOCX_ENGINE_PATH` with the absolute path to the built engine executable or DLL. A DLL requires `dotnet` on `PATH`. The package ships engine source; see the [engine build instructions](DEVELOPMENT.md#setup) when you need to build it.

Both hosts expose the same seven DOCX tools and `/docx-doctor`. Linux verification covers Pi 1.6.0 and OMP 19.2.1. Windows, macOS, and LibreOffice rendering have not been verified in this OMP change.

Run `/docx-doctor` to check the document engine, renderer, fonts, platform, and workspace.

## Renderer selection

Automatic mode prefers ONLYOFFICE and falls back to LibreOffice. Override it with:

```text
PI_DOCX_RENDERER=onlyoffice
PI_DOCX_RENDERER=libreoffice
```

Use `ONLYOFFICE_X2T_PATH` or `LIBREOFFICE_PATH` for a nonstandard installation. `ONLYOFFICE_ALL_FONTS_PATH` selects an existing `AllFonts.js` font cache. The adjacent `font_selection.bin` is copied when present. A headless setup can generate these files with the installed converter:

```bash
mkdir -p "$HOME/.cache/docx-fonts"
/opt/onlyoffice/desktopeditors/converter/x2t -create-allfonts "$HOME/.cache/docx-fonts"
export ONLYOFFICE_ALL_FONTS_PATH="$HOME/.cache/docx-fonts/AllFonts.js"
```

This command scans installed fonts and requires a converter version supporting `-create-allfonts`. You can also use the cache produced by your existing Desktop Editors setup.

## Safe editing flow

1. Ask your agent to inspect the source document.
2. Read only the relevant content and render pages when layout matters.
3. Ask for a preview of the intended change.
4. Review the preview and source-change warning.
5. Create a new output document.
6. Compare and validate the output before using it.

Overwriting the source requires interactive TUI or RPC confirmation and creates a recovery copy. Print/JSON execution refuses source overwrite. Declining or cancelling the dialog leaves the source unchanged. Host cancellation propagates to the dialog and running conversion/engine processes. A changed source or destination stops the edit rather than silently replacing newer work.

## Supported changes

The package supports common text, paragraph, table-cell, row, formatting, hyperlink, and document-property changes. Unsupported or ambiguous edits are refused.

Signed documents, encrypted files, active content, and changes likely to lose unsupported Word features are blocked.

## Rendering and compatibility

ONLYOFFICE and LibreOffice previews can differ from Microsoft Word. Rendering is for practical layout review, not a promise of pixel-identical output.

Macros and active content are never executed. External content is not fetched during rendering. Documents with unsafe or unsupported relationships may be refused.

## Troubleshooting

- Run `/docx-doctor` when inspection or rendering reports a missing dependency.
- Check the selected renderer and font availability when layout differs.
- Reinspect the source when your agent reports that it changed.
- Save to a new file when overwrite protection blocks the destination.
- Use the contributor guide for supported selector, operation, error-code, and preservation matrices.

## Limits and local storage

Page previews default to page 1 at 150 DPI. Select at most 20 pages, at 72 to 300 DPI; PNG results have a combined 50 MiB limit. Conversion defaults to a 120-second timeout.

Private staged revisions and rendered artifacts live below the system temporary directory, controlled by `TMPDIR` on Linux. Staged revisions expire after 24 hours and cannot be committed afterward. Large reports may be written to private files there; the tool returns their paths. Keep these locations private and remove obsolete document artifacts when they are no longer needed. Source overwrite recovery copies remain beside the source.

The tools inspect and read template or macro-enabled Office packages where supported, but mutation accepts `.docx` only. Active content is blocked before rendering; it is never run. Renderer font metrics and pagination may differ from Word.

## Updates

Restart Pi or OMP after updating. Existing revisions use the same format, integrity checks, and expiry policy in both hosts. Reinspect and restage if a revision expires or its source changes. To recover an overwritten original, preserve the new output separately and restore the reported recovery copy.
