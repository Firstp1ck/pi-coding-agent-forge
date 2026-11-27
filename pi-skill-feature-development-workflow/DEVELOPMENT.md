# Development guide: Feature Development Workflow

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/feature-development-workflow/SKILL.md` — routing, portable workflow, lightweight path, safety rules, and Pi mapping.
- `skills/feature-development-workflow/references/COMPLEX-FEATURE-CONTRACT.md` — canonical-plan, implementation, integration, review, report, waiver, and complex-completion requirements.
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

The adapter contract tests preserve native Pi `subagent` support while accepting T3's app-owned `delegate_task`, including harness-prefixed names. They also require provider/model discovery through `orchestrator_capabilities`, retain fail-closed delegation outcomes and keep harness-specific mechanics outside the portable workflow.

## OMP delivery verification

Keep `SKILL.md` and `references/COMPLEX-FEATURE-CONTRACT.md` unchanged when updating host setup guidance. OMP uses the portable core through its native `task` capability, subject to the existing outcome checks. Do not translate the Pi adapter into OMP commands or inject provider/model defaults.

Run OMP 19.2.1 from an empty workspace with a disposable HOME and XDG directories. Use an environment allowlist that excludes authentication and provider variables. On hosts with `t3-build`, run verification and packaging through that launcher and create scratch with `mktemp -d` under its TMPDIR.

With those isolation controls in place, run:

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-feature-development-workflow
omp read skill://feature-development-workflow
omp read skill://feature-development-workflow/references/COMPLEX-FEATURE-CONTRACT.md
npm pack --dry-run --ignore-scripts --json /absolute/path/to/pi-skill-feature-development-workflow
```

Save each command, stdout, stderr, and exit code. Assert the complete delivered bodies, or at least two independently selected critical passages from each document. Include the lightweight exemption and mandatory capability stop in the skill check, and the implementation-worker and independent-review requirements in the reference check. This verifies discovery and instruction delivery, not model compliance or successful worker execution.

From the repository root, validate the routing fixture against this package explicitly:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs --skill-root pi-skill-feature-development-workflow/skills --fixtures pi-skill-feature-development-workflow/tests/routing --json
```

Also run the existing Python suite, Markdown whitespace, balanced-fence, and local-link checks. For terminal screenshots, preserve real OMP PTY bytes and replay them in xterm.js through headless Chromium. Record the package tree, instruction hashes, commands, isolated paths, exit codes, and renderer versions beside the PNGs. Do not substitute a generated summary screen for terminal evidence.

## Slice and migration planning

The complex contract now calls for verifiable vertical slices and explicit blocking edges, with expand-contract or a named atomic integration boundary when independent green slices are impossible. Changed interfaces state applicable invariants, compatibility, ownership, and failure/recovery behavior. Existing worker counts, review gates, provider rules, and report requirements remain intact.
