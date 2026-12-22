# Development guide: Lab QC Presentation Theme

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/lab-qc-presentation-theme/SKILL.md` — routing and workflow instructions.
- `skills/lab-qc-presentation-theme/references/THEME-SPEC.md` — detailed theme specification.
- `skills/lab-qc-presentation-theme/assets/starter-template.html` — static deck starter.
- `skills/lab-qc-presentation-theme/assets/lab-qc-theme.css` — reusable green laboratory CSS.
- `skills/lab-qc-presentation-theme/assets/lab-qc-deck.js` — keyboard navigation, overview, notes, and print/PDF support.
- `skills/lab-qc-presentation-theme/scripts/validate_deck.py` — offline deck check with JSON output. Exits 0 without errors, 1 with errors, 2 on bad input. Figures missing from the source are listed for review and are not errors.
- Contract tests validate package structure and required guidance.

## Verification

```bash
cd <package-root>
npm test
```

## OMP compatibility verification

OMP 19.2.1 discovers the existing `pi.skills` entry. Preserve the skill instructions, theme specification, CSS, JavaScript, starter template, and source-note fixture byte for byte during delivery changes. No presentation policy or deck redesign is part of this compatibility work.

The archive includes all three package guides, the license, the full skill directory, its Python tests, and `tests/fixtures/source-notes.md`. The fixture records prior-deck provenance for contributors; it is not source content to reuse in user presentations. Tests require Python 3 and no additional dependencies.

Run these commands from the package directory:

```bash
npm test
npm pack --dry-run --json
npm pack --json
```

Extract the actual archive into an empty directory, compare its files with source bytes, and run `npm test` from the extracted `package` directory. Confirm every referenced asset, the theme specification, all three guides, and the source-note fixture are present.

For runtime checks, use disposable HOME, XDG directories, and working directories with an environment allowlist that excludes live provider credentials, sessions, and memory. On hosts with a resource limiter, run tests, packaging, and rendering through that launcher using its NVMe scratch directory.

1. Run `omp plugin link /absolute/path/to/pi-skill-lab-qc-presentation-theme` in isolated state, then start a fresh process and run `omp read skill://lab-qc-presentation-theme`. Compare the complete delivered body with source. Independently assert the German default and current-source-only instructions, plus the privacy and overwrite boundaries.
2. Read `references/THEME-SPEC.md` and every bundled asset through the linked paths reported by OMP. Append `:raw` to file reads to avoid numbered lines or truncation. Compare delivered bytes with source, including the source-note fixture.
3. Install into isolated Pi state and use RPC `get_commands` to confirm `skill:lab-qc-presentation-theme` discovery.
4. Run the Python suite in source and extracted archive. Verify archive bytes, referenced resources, Markdown whitespace, fences, headings, and local navigation. A headless fixture can check the bundled deck mechanics with a synthetic local logo without altering the assets.
5. Capture actual OMP PTY output, preserve raw bytes and exact commands with exit codes, and render through `dev/omp/render-terminal.mjs` from the repository root using xterm.js 6.0.0 and headless Chromium. Retain package-tree, source, archive, raw-output, and PNG hashes beside the evidence.

These checks prove instruction and resource delivery, Pi discovery, and archive integrity. They do not establish model compliance or the quality of a model-created deck. Never use live host configuration or external inference for these checks.
