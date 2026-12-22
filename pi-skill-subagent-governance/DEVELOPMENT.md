# Development guide: Subagent Governance

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/subagent-governance/SKILL.md` — narrow trigger description and the core rules inline. It links each reference at its point of use. The contract test keeps it under 8,000 bytes.
- `skills/subagent-governance/references/WORKER-AND-REVIEW-CONTRACTS.md` — an example worker task, how to judge a handoff, the reviewer task, and finding dispositions.
- `skills/subagent-governance/references/RETRY-AND-RECOVERY.md` — child states and next steps, writers, attempt limits, and quorums.
- `skills/subagent-governance/references/PI-EXECUTION-ADAPTER.md` — the only Pi-specific file: discovery, roles, model precedence, retry helpers, and escalation. It names no model, because a table of model IDs goes stale and contradicted local policy.
- `skills/subagent-governance/scripts/check_scope.py` — read-only check of changed paths against the write boundary. It compares with the merge base, so later commits on the base branch do not count.
- `skills/subagent-governance/tests/test_skill_contract.py` — standard-library test of the package structure and the scope check. It does not pin sentences of the policy.
- `tests/routing/subagent-governance.json` — positive, negative, and ambiguous routing cases.

## Intended routing

Route here only when the parent is about to launch, replace, or accept delegated children: declaring plan-backed worker contracts, sequencing or isolating writers, reacting to a failed or partial delegated run, integrating results, or dispositioning reviewer output. Do not route ordinary turns, launch syntax and tool arguments, agent or workflow authoring, cost and status inspection without a pending decision, direct implementation work, or feature completion gates. Positive, negative, and ambiguous examples live in the routing fixture, not in `SKILL.md`.

The name `subagent-governance` is deliberate: it must not collide with, shadow, or substitute for a harness mechanics skill such as `pi-subagents`.

## Design history

0.1.6 cut `SKILL.md` from about 18 KB to under 7 KB. Session transcripts showed hosts loading the skill for routine requests with no delegation, because the old text asked for a role-fit preflight "on ordinary turns whenever delegation is plausible". Current models choose delegation well without a mandatory preflight or fixed role catalogue, so 0.1.6 removed:

- the nine-step workflow and its completion criteria;
- the role-fit preflight and balanced specialist-routing catalogue (Pi role names stay in `PI-EXECUTION-ADAPTER.md`);
- the Should-trigger and Should-not-trigger lists (kept in the routing fixture);
- the Invocation Design section (naming rationale above);
- restated harness mechanics and the package verification section (kept below).

Rules that lived only in the removed text moved to `WORKER-AND-REVIEW-CONTRACTS.md`: do not end a non-interactive turn with background results outstanding, do not use long shell timeouts in place of lifecycle tracking, and keep the governance decision inspectable.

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

Verify against installed OMP with a disposable HOME, XDG directories, agent directories, and two separate project directories. Disable implicit local providers and keep credentials out of the environment. On hosts with a resource limiter, put the launcher before `env -i` so all test, packaging, install, and rendering child processes remain in its resource scope.

Link source once with `omp plugin link <absolute-package-directory>`. In fresh processes from both projects, read the complete skill and each reference with `omp read skill://subagent-governance` and the corresponding `/references/<filename>` suffix. Compare each full delivered body byte-for-byte with source and check independent parent-only and live-child retry passages. Repeat with an actual final-version archive extracted outside the checkout, after comparing every archive member with its source bytes and confirming all guides ship.

Use isolated Pi 1.6.0 native local installation and RPC `get_commands` discovery for both source and extracted archive, without sending a model prompt. Capture actual OMP PTY instruction and reference output and render it with pinned xterm.js 6.0.0 in headless Chromium. Keep raw bytes, exact commands, allowlisted environments, statuses, failed attempts, and source/archive/artifact hashes with the evidence.

These checks prove delivery, packaging, and discovery. They do not test model compliance, real task delegation, provider availability, or runtime enforcement. Independent review and readiness acceptance belong to the integration owner.
