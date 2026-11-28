# Development guide: Subagent Governance

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/subagent-governance/SKILL.md` — routing, scope boundary, reference router, and the portable workflow with its core admissibility invariants inline.
- `skills/subagent-governance/references/WORKER-AND-REVIEW-CONTRACTS.md` — worker task and handoff contracts, integration supervision, reviewer request contract, and finding dispositions.
- `skills/subagent-governance/references/RETRY-AND-RECOVERY.md` — failure classification, live-child deduplication, attempt budgets, write safety, and quorum exhaustion.
- `skills/subagent-governance/references/PI-EXECUTION-ADAPTER.md` — the only Pi-specific file, including discovery, launch posture, local model defaults, retry helpers, and escalation.
- `skills/subagent-governance/tests/test_skill_contract.py` — standard-library contract test.
- `tests/routing/subagent-governance.json` — positive, negative, and ambiguous routing cases.

## Intended routing

Use when the parent is deciding whether to delegate to one or more children, what outcomes and plan-backed worker contracts to declare, how to sequence or isolate writers, how to react to a failed or partial delegated run, or what to do with reviewer output. Do not route launch syntax and tool arguments, agent or workflow authoring, cost and status inspection without a pending decision, direct implementation work, or feature completion gates.

## Verification

```bash
cd <package-root>
npm test
npm pack --dry-run --json
```

Tests require Python 3.10+ and use only the standard library. The package has no npm runtime dependencies.

From the repository root, validate the package's routing fixture against its explicit skill root, then validate repository fixtures without reading personal settings:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs \
  --fixtures pi-skill-subagent-governance/tests/routing \
  --skill-root pi-skill-subagent-governance/skills --json
node dev/scripts/validate-skill-routing-fixtures.mjs --json
```

The package contract suite and package routing fixture both ship in the archive. Run `npm test` from the extracted package root as well as from source. The repository routing validator is source-only and does not ship with this package.

## OMP compatibility contract

OMP 19.2.1 falls back to the existing `pi.skills` manifest. No separate OMP entry point or policy rewrite is needed. Preserve the portable admissibility rules and all three references. `PI-EXECUTION-ADAPTER.md` remains Pi-only; OMP's native host owns task syntax, available roles, and lifecycle mechanics.

Verify against installed OMP with a disposable HOME, XDG directories, agent directories, and two separate project directories. Disable implicit local providers and keep credentials out of the environment. On hosts with `t3-build`, put the launcher before `env -i` so all test, packaging, install, and rendering child processes remain in its resource scope.

Link source once with `omp plugin link <absolute-package-directory>`. In fresh processes from both projects, read the complete skill and each reference with `omp read skill://subagent-governance` and the corresponding `/references/<filename>` suffix. Compare each full delivered body byte-for-byte with source and check independent parent-only and live-child retry passages. Repeat with an actual final-version archive extracted outside the checkout, after comparing every archive member with its source bytes and confirming all guides ship.

Use isolated Pi 1.6.0 native local installation and RPC `get_commands` discovery for both source and extracted archive, without sending a model prompt. Capture actual OMP PTY instruction and reference output and render it with pinned xterm.js 6.0.0 in headless Chromium. Keep raw bytes, exact commands, allowlisted environments, statuses, failed attempts, and source/archive/artifact hashes with the evidence.

These checks prove delivery, packaging, and discovery. They do not test model compliance, real task delegation, provider availability, or runtime enforcement. Independent review and readiness acceptance belong to the integration owner.
