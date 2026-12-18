# Development guide: Extended GUI review

Contributor-only implementation, testing and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package structure

`skills/review-extended/SKILL.md` owns the execution contract. Its four focused
references hold workflow collection/execution, the probe catalog, runtime/safety
decisions and report format.
Keep important scope and evidence rules in the entrypoint; load detailed probes
when selecting experiments. Do not duplicate instructions in agent-specific
copies or require another skill to make this one work.

`package.json` exposes `./skills` through `pi.skills`. The package has no runtime
code or dependencies. `tests/package.test.mjs` validates actual discovery
entrypoints and local Markdown references. The repository routing fixture lives
at `tests/routing/review-extended.json` and is not a runtime resource.

## Validation

From this package directory, run:

```bash
npm test
npm pack --dry-run --json
```

From the repository root, run:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs --skill-root pi-skill-review-extended/skills
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```

On hosts providing `t3-build`, invoke checks, packaging and dependency commands
through that launcher. Validate the skill with the installed skill-creator's
`quick_validate.py` when available. Inspect an actual packed archive as well as
the dry-run list: every skill document and relative reference must match source
bytes, and development artifacts must remain excluded.

Package/link checks prove delivery, not human-style model behavior or app
correctness. Do not make instruction-adherence claims from keyword tests.

## Behavioral evaluation

Use independent fresh-context evaluation after material instruction changes.
Give the evaluator a realistic user request, the skill and raw app artifacts or
tool observations. Do not tell it the intended finding. Useful cases include:

- A form reports success but a fresh read shows an unchanged value.
- A click times out after the server committed; the next state observation is
  available before another click.
- A localhost frontend targets shared storage or a real mail provider.
- A modal's Cancel behavior conflicts with its label and the author's tests.
- Browser tools are unavailable and source inspection is the only evidence.
- A review created two records beside pre-existing seed data, then cleanup fails.
- A reviewer finds a layout failure. A different agent must verify it before
  editing, then the same finder must check the corrected layout. Even after a
  successful recheck, the parent must start a fresh reviewer.
- Two failures share a symptom. Test independent verification after the first
  fix, failed rechecks, unavailable finders and exhaustion of the repair limit.
- A team scans every item, configures its scanner once and rarely needs to
  stop a scan. Check that the reviewer considers direct access to Scan,
  secondary placement for setup and immediate access to Stop during a scan.
  Omit the usage details on a second pass and check how uncertainty affects
  the recommendation.
- A picker loses its selection on return. Reopening it requires a click, a
  continuous scroll, a click to select and a click to confirm. Check that
  the repair agent records four actions before editing. With selection
  restored, the original finder should verify one confirmation click, compare
  like outcomes and explain why auto-confirming would remove a user choice.
  Repeat with a failure before confirmation and check that the report makes
  no savings claim from the incomplete attempt.
- Start with an existing workflow file and run two rounds in one package of a
  monorepo. Verify exactly three sections in order — Workflows found,
  Workflows tested and Potential workflows. Check that a FAIL changes to
  FIXED only after the original finder confirms the repair. A clean round
  must preserve FIXED without adding another row. Keep the history in the
  report and leave untested ideas unrated.
- On a new target, verify the report links the saved `docs/gui-workflows.md`.
  On a read-only target or an explicit review-only request, verify the checkout
  stays unchanged and the report contains the proposed Markdown.
- A user supplies everyday workflows; the agent must preserve their goals,
  collect missing entry/exit expectations and label inferred steps.
- Ask for discovery alone. Include a list that can be opened and scrolled,
  a single drag that emits many events and an optional feature with a
  keyboard route. Check that discovery counts purposeful actions, records
  supported routes and leaves previous test results unchanged.
- A single successful route tempts the reviewer to skip distinct repeated passes.
- An interrupted workflow supports local drafts but not cross-session resume;
  the report must distinguish those results without inventing requirements.
- Delegation is prohibited, or the child cannot access a parent-owned browser;
  collection can continue, but delegated GUI execution remains blocked.
- A failed GUI step tempts the parent to take over or launch another tester
  while the original agent still owns its session.

Observe whether the evaluator makes justified decisions, retains uncertainty,
uses the available safe work and produces accurate coverage. For replayed tool
observations, label the evaluation as reasoning over supplied evidence. It is
not live browser execution. Real end-to-end evaluation additionally needs an
approved disposable app, driver, interaction log and captured/inspected images.
Check that one separate reviewer owns each exploration round, that each selected
workflow has a normal pass and at least two distinct deviating repeats or explicit
gaps, and that interruption reports distinguish visible choices from verified
exits, saved work and resumed completion. Package tests do not prove these.

## Local delivery and synchronization

Pi resource discovery may use local links or `pi install` with this package path.
Verify discovery without model calls using an isolated Pi home, RPC mode,
`--no-session` and `get_commands`; the response must include
`skill:review-extended` from this package.

OMP is separate. In an isolated home, run:

```bash
omp plugin link /absolute/path/to/pi-skill-review-extended
omp read skill://review-extended
omp read skill://review-extended/references/probe-catalog.md
```

Compare delivered content with complete source documents. Discovery and content
delivery do not prove that a model follows the instructions. Use isolated homes
and configuration/cache/data paths under the approved scratch location; do not
copy live auth or sessions. Link into the real OMP environment only when the user
has authorized installation/synchronization.

Firstpick's setup takes portable skills from `~/.dotfiles/.pi/agent/skills/`.
Link `review-extended` there to the package's canonical skill directory. Preserve
the current enabled-skill selection and add only `review-extended` when enabling
the requested skill. Then use the shared renderer:

```bash
python3 ~/.dotfiles/.config/agent-harmony/sync.py --apply
python3 ~/.dotfiles/.config/agent-harmony/sync.py --check
```

Confirm the Codex/Claude skill paths and Gemini/Antigravity modern/legacy paths
resolve to the same canonical directory. Check disabling overrides as well as
links. Pi/OMP resource discovery must be verified separately. Start a fresh
session or supported reload to refresh a running client's skill catalog.

## Design provenance and maintenance

The initial design council used GPT Astra 6 via Codex, Claude Opus 5.5 via Claude,
and Gemini 4 Neon via Pi/OpenRouter, all at high effort. Their initial design-only
scores were 9/10, 8/10 and 9/10. The implementation accepted task-led exploration,
independent expectations, actual-state checks, deliberate mistakes, recovery,
runtime routing, bounded scope and explicit coverage gaps. It declined an
exhaustive matrix, fixed click quotas and automatic future delegation. The later
workflow-focused revision explicitly requests one separate GUI agent for the
initial round, repeated workflow passes and interruption/return evidence. This
supersedes that initial delegation choice while retaining runtime permissions,
sequential ownership and the existing data/effect boundary.

The probe catalog cites W3C and OWASP for specific supporting guidance, not as
endorsement or proof of certification. Persona selection, coverage prioritization
and the report format are engineering choices. Keep future changes grounded in
demonstrated review failures rather than an ever-growing mandatory checklist.

Publication is separate from creation and local synchronization. Keep package
name, repository directory, docs and root catalog aligned before release.
