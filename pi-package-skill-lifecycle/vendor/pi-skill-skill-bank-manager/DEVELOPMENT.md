# Development guide: Skill Bank Manager

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host entries and contracts

`index.ts` retains the Pi default registration and exports `registerSkillBankManager`. `omp.ts` registers the same tools and commands, adding `concurrency: "exclusive"` to `skillbank_run_tests`. The OMP manifest repeats both extension and skill resources because it replaces the Pi manifest rather than merging with it. Pi registration keeps its previous scheduling metadata. There are no new runtime dependencies or first-party minimum-version requirements.

The four unchanged tool names are `skillbank_audit`, `skillbank_find_overlap`, `skillbank_prune_plan`, and `skillbank_run_tests`. Audit accepts optional `outputPath`, `includeProject`, and `cwd`. Overlap/prune accept those same optional fields. Test planning accepts optional `skill`, `run`, `timeoutMs` (1000–600000), `includeProject`, and `cwd`. Defaults and schemas remain shared between hosts.

Results retain `content` text and `details`. Audit details contain `outputPath`, `summary`, `overlapGroups`, `unresolved`, and `records`; overlap contains `outputPath`, `overlapGroups`, and `summary`; prune contains `outputPath` and `summary`. Test planning returns `{ run: false, plan }`; execution returns `{ run: true, results }`, where each entry includes the original plan entry and its unmodified host `result`.

OMP 19.2.1 and Pi execution results use `stdout`, `stderr`, `code`, and `killed`. Verify actual fields at the host boundary before changing formatting or translating results. Do not assume a zero exit means tests passed when the process was killed. An already aborted signal refuses execution before launch. After a command returns, cancellation preserves that observed result and stops the loop; it never launches another package. Startup errors propagate rather than becoming successful empty output.

## Inventory and delivery

`src/audit.ts` owns discovery, Pi settings filters, path aliases, overlap scoring, plans and Markdown rendering. `auditSkillBank` accepts explicit `agentDir`, `cwd`, `settingsPath`, `includeProject`, and `now` for isolated callers. Preserve the default `PI_CODING_AGENT_DIR`/Pi bank selection and policy in `skills/skill-bank-manager/SKILL.md`; native OMP inventory support would require a separate design decision.

`buildSkillTestPlan` selects exact names or all discovered records, including disabled skills; package test scripts produce `npm test`, deduplicated by package directory. A skill tests directory without a package test script produces `bun test`. Explicit execution is arbitrary trusted package code. The audit CLI is `scripts/skillbank-audit.ts`, shipped with a Bun shebang.

The skill refers to the enclosing lifecycle policy at `../../../../references/SKILL-LIFECYCLE-POLICY.md` when available. The vendor archive alone does not supply that parent reference. Preserve the skill bytes and test complete parent policy delivery at the enclosing bundle integration gate. The native vendor link verifies the complete local skill; it does not establish parent bundle delivery or model compliance.

## Verification

Use the host build launcher before an allowlisted disposable environment. Set HOME, XDG directories, agent directory and TMPDIR on private NVMe storage. Do not load live bank, credentials, memory or providers. With existing read-only TypeBox dependencies available outside the checkout:

```bash
t3-build env -i PATH="$PATH" HOME="$fixture_home" TMPDIR="$fixture_tmp" \
  PI_CODING_AGENT_DIR="$fixture_agent" bun test
```

`tests/audit.test.ts` covers package filters, top-level aliases and overlap. `tests/extension.test.ts` checks identical schemas, native exclusive scheduling, plan-only execution, exact selection, cancelled launch/continuation and honest host result rendering. The new scheduling/cancellation assertions must fail against the original runtime.

`tests/host-runtime.py` exercises installed hosts through a genuine PTY and a bounded synthetic loopback provider. It copies the source or extracted archive into a private graph, uses existing TypeBox dependencies read only, links the native plugin, invokes the four tools and three commands, and retains wire data, result fields, independently expected names/filters/paths, protected hashes, reports, subprocess records, raw PTY frames, failure records and cleanup state. Run it under the launcher, allowlisted environment and loopback-only namespace:

```bash
t3-build env -i PATH="$PATH" HOME="$fixture_home" TMPDIR="$fixture_tmp" \
  PYTHONDONTWRITEBYTECODE=1 LANG=C.UTF-8 TZ=UTC \
  unshare -Urn python3 tests/host-runtime.py \
    --package /absolute/source-or-extracted-package \
    --policy /absolute/parent/references/SKILL-LIFECYCLE-POLICY.md \
    --out /absolute/new-evidence-directory --host omp
```

The parent lifecycle policy is required for complete reference delivery. Source checkouts locate it automatically; standalone extracted archives must supply `--policy` pointing to a retained parent policy file. A missing policy stops before fixture output, provider startup or host launch.

Repeat with `--host pi`. Use `--baseline` only against the original package to retain the expected native scheduling failure. Host binaries must be on PATH. Render genuine `.ansi` captures with repository `dev/omp/render-terminal.mjs`, pinned xterm.js 6.0.0 and headless Chromium; inspect the PNGs before claiming visual verification.

Pack with `npm pack --ignore-scripts` into private scratch, extract outside the checkout, compare every archive member byte-for-byte with source, then repeat applicable tests and host flows. Preserve failed attempts. Source, archive, host execution, visual inspection, parent integration and independent acceptance remain separate evidence gates. No registry installation, publication, native full compilation, non-Linux behavior or external model compliance follows from these fixture checks.
