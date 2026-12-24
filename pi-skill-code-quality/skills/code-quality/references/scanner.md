# Scanner options and safety

Reference for the optional local scanner (`scripts/scan.mjs`) bundled with `code-quality`.

## Commands

Run from the target repository root with `<skill-dir>` set to this skill's directory (`node <skill-dir>/scripts/scan.mjs --help` prints all flags):

- `scan --base <commit> --scope <root> [--include-untracked] [--format human|json] [--out <new-file>]` — compare a Git baseline with the current worktree.
- `snapshot --scope <root> [--include-untracked] [--format human|json] [--out <new-file>]` — capture a current scoped observation (works without Git).
- `compare --before <saved-report> --after <saved-report> [--format human|json] [--out <new-file>]` — compare two compatible saved snapshots.

## Options and limits

- `--scope <root>` is always relative to the repository root, even from a subdirectory.
- `--out <new-file>` is create-only and must point outside every selected scope; it never overwrites an existing file.
- `--git <trusted-path>`, `--ast-grep <trusted-path>`, and `--jscpd <trusted-path>` accept explicit trusted executable paths outside the reviewed checkout. The scanner never installs tools or runs repository scripts.
- Fixed safety limits: 60 s total runtime, 5,000 selected files, 64 MiB retained bytes, 2 MiB per file, 20 s per subprocess, 1,000 rows per report section.

## Optional structural analyzers

- `ast-grep` (expected `0.45.3`): direct `console.log` / `print` pattern candidates for JS, TS, and Python. Parse completeness is unestablished, so results remain `partial`.
- `jscpd` (expected `5.2.0`): token-clone spans for JS, TS, and Python.
- Both adapters verify an explicit trusted absolute executable outside the checkout and its exact `--version` across Linux, macOS, and Windows (and additionally verify the pinned SHA-256 hash on `win32-x64`).
- Callable complexity, analyzer-defined SLOC, and erosion are not implemented by this scanner and are always reported as unavailable; do not treat unavailable or partial results as a clean quality gate.

## Privacy

The scanner makes no network requests, sends no telemetry, and never modifies source files or the Git index.
