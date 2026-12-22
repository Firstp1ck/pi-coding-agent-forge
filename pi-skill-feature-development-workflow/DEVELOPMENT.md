# Development guide: Feature Development Workflow

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/feature-development-workflow/SKILL.md` — routing, scope, implementation, verification, and authorization guidance.
- `skills/feature-development-workflow/references/COMPLEX-FEATURE-CONTRACT.md` — planning, compatibility, migration, integration, and recovery guidance for substantial work.
- `skills/feature-development-workflow/tests/test_skill_contract.py` — standard-library contract test.
- `tests/routing/feature-development-workflow.json` — positive, negative, and ambiguous routing cases.

## Intended routing

Use for a user-authorized request to add a new product or system capability where implementation workflow governance is needed. Do not route bug fixes, refactors, documentation-only or test-only work, planning/research/review alone, troubleshooting, operations, or questions that do not request feature delivery.

## Verification

```bash
cd <package-root>
npm test
node -e "JSON.parse(require('node:fs').readFileSync('tests/routing/feature-development-workflow.json', 'utf8')); console.log('routing JSON: PASS')"
npm pack --dry-run --json
```

Tests require Python 3.10+ and use only the standard library. The package has no npm runtime dependencies.

The tests check frontmatter, packaged resources, routing-fixture structure, and private-data exclusions. They do not establish model adherence or impose specific worker counts, review counts, or document wording.

For a manual exercise, compare two bulk label edits that both reject viewers. One calls the project's permission check and the other copies its current condition. The workflow should identify the duplicate, verify that authorized edits still work and distinguish inspection of the call path from executed permission tests.

## OMP delivery verification

Run OMP 19.2.1 from an empty workspace with a disposable HOME and XDG directories. Use an environment allowlist that excludes authentication and provider variables. On hosts with a resource limiter, run verification and packaging through that launcher and create scratch with `mktemp -d` under its TMPDIR.

With those isolation controls in place, run:

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-feature-development-workflow
omp read skill://feature-development-workflow
omp read skill://feature-development-workflow/references/COMPLEX-FEATURE-CONTRACT.md
npm pack --dry-run --ignore-scripts --json /absolute/path/to/pi-skill-feature-development-workflow
```

Compare the delivered bodies with the source files. This verifies discovery and instruction delivery, not model compliance or successful implementation.

From the repository root, validate the routing fixture against this package explicitly:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs --skill-root pi-skill-feature-development-workflow/skills --fixtures pi-skill-feature-development-workflow/tests/routing --json
```

Also run the existing Python suite, Markdown whitespace, balanced-fence, and local-link checks. For terminal screenshots, preserve real OMP PTY bytes and replay them in xterm.js through headless Chromium. Record the package tree, instruction hashes, commands, isolated paths, exit codes, and renderer versions beside the PNGs. Do not substitute a generated summary screen for terminal evidence.

## Slice and migration planning

The complex contract now calls for verifiable vertical slices and explicit blocking edges, with expand-contract or a named atomic integration boundary when independent green slices are impossible. Changed interfaces state applicable invariants, compatibility, ownership, and failure/recovery behavior. Worker and review effort follows risk and explicit user or repository requirements.
