# Development guide: Code workflow skills

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package layout

Each skill lives in `skills/<name>/` with two files:

- `SKILL.md` — frontmatter (`name`, `description`, optional `argument-hint`, and `disable-model-invocation: true`) followed by the workflow instructions.
- `agents/openai.yaml` — the Codex policy with `policy.allow_implicit_invocation: false`.

`package.json` declares `"pi": {"skills": ["./skills"]}` and ships `skills` in `files`. There is no runtime extension or dependency. The npm name still contains `prompts` for continuity with the 0.1.x prompt-template releases, which shipped `commands/*.md`.

Skills do not substitute placeholders. Each `SKILL.md` that takes input tells the agent to read the text after the command, or the request in the invoking message. `implement` takes a leading path as the plan document, keeps a quoted path together, and treats any other text as the request to plan. Do not reintroduce `$ARGUMENTS`, `$@`, `$1`, or `${...}` placeholders.

## Skill contracts

- `fix` — fix a reported issue end-to-end with verification.
- `test-audit` — audit test quality and runtime; `--fix` permits confirmed test and test-setup corrections only.
- `edge-case-review` — request a read-only Neon edge-case search and independently verify candidates.
- `work-on` — start or update work from an outcome; assess existing work with DROP or CONTINUE before proceeding.
- `implement` — implement a complete plan document, or one it writes from the request, through delegated waves, review, edge-case search, and VM or GUI verification, ending in an unmerged pull request. Model fallbacks belong to host guidance, not to this skill. A blocking defect left after two review rounds blocks the pull request.
- `incident` — triage incidents with impact, severity, mitigation, and investigation plan.
- `issue-fix` — turn an issue into root-cause analysis and implementation plan, one file per issue in the repository's plan folder.
- `issue-new` — draft a clean maintainer-friendly issue in the reply; it never posts.
- `land-page` — build five distinct landing-page concepts at `/1` through `/5`.
- `recommended`, plus the generated, deprecated alias `recomended` — implement the latest agent recommendations, excluding any points supplied in the invocation input.
- `review`, plus the generated, deprecated alias `code-review-prompt` — review code for correctness, security, performance, and maintainability.
- `sum-issue` — give a read-only DROP or CONTINUE recommendation, verified status, and one next action.

## Work relevance and resumption

`skills/work-on/` replaces `skills/project/` without an alias. Keep its new-work path and the shared explicit-invocation policy. Existing work must pass a relevance assessment before implementation resumes. `skills/sum-issue/` owns the read-only briefing; it does not invoke an execution workflow. Both resolve available code, plan, conversation, issue, and PR evidence instead of trusting an old summary.

DROP requires clear evidence that the goal is complete, superseded, removed, or no longer useful under current requirements. CONTINUE is the default when dropping is uncertain. A useful goal with an obsolete implementation is CONTINUE with rework identified. Neither decision expands authorization. Preserve `modernize` as the owner of PR modernization and keep cleanup and thread settlement in their existing workflows.

When changing these instructions, review these cases:

- An active unfinished task gets CONTINUE and a concrete next step; `work-on` resumes within scope while `sum-issue` only reports.
- A verified merged fix that resolves the goal gets DROP with evidence; neither workflow automatically closes or deletes resources.
- A useful goal with an obsolete implementation gets CONTINUE with the smallest credible rework identified before execution. A material scope change needs a decision first.
- Another open PR, missing remote access, or an old thread alone does not justify DROP. State evidence gaps and distinguish an open replacement from a merged solution.
- A new outcome still follows the normal implementation or planning path. A DROP record does not mark unfinished plan milestones complete.

The rename must ship `skills/work-on/SKILL.md` and its Codex policy while removing `skills/project/`. Check package contents and host discovery after refreshing links. Structural validation does not prove that a model follows the decision rules.

## `land-page` contract

The skill treats its invocation input as optional design or project context. Keep these requirements intact when revising it:

- Five implemented concepts at `/1` through `/5`.
- A usable concept switcher on every route.
- Meaningfully different art direction rather than palette-only variations.
- Real copy and working interactions.
- Responsive and accessible output.
- Repository inspection before edits and verification afterward.
- Conflict handling for existing routes and approval before major dependency changes.

The skill stays framework-neutral so it can follow the target project's router and component conventions. It moved here from the unpublished `@firstpick/pi-prompts-frontend` package, which was removed.

## `fix` evidence contract

The skill distinguishes observed failures, baseline failures, and inferred causes. It preserves dirty work, derives independent regression expectations, validates the original scenario after fixing, and removes temporary instrumentation. Production-only failures can use captured evidence with explicit limits instead of inventing a successful reproduction.

Before edits, it records the issue's requirements and applicable preservation constraints from the request and project sources. Before completion, it reviews the final diff and verification evidence against that checklist, marks each item satisfied, unmet, or unverified, and resolves confirmed deviations within scope. Changes made during review require affected checks and requirements to be reassessed. Unmet or unverified required behavior prevents a completion claim and must appear in the final report. Review effort follows risk and the project's independent review rules; delegation and new dependencies are not mandatory for every fix.

Review findings labeled low, minor, P3, P4, nit, optional, or suggestion pass a gate before any edit. The worker answers nine questions from the user's side: a realistic path, the cost of breakage, one-way versus two-way damage, whether the user would notice, the fix's own cost, frequency, an existing boundary check, the fix's risk, and a cheaper mitigation. One-way damage is fixed regardless of the label, and a cheaper mitigation replaces a larger fix when it removes the one-way or silent damage. Other findings without a realistic, costly path are deferred with those answers. Pre-existing weaknesses are reported, not fixed. The low-impact fixes from one review stay inside the reviewed change's files and functions and add no more production lines than it did, not counting tests. A larger fix is reported as a design decision for separate approval. Shared host policy refers to the gate by its heading, "Low-impact review findings", so keep that heading. This keeps a small reviewed change from growing into a rewrite through accepted nits: session analysis showed 76% of low and 61% of nit findings were implemented, against 86% of high ones.

## Focused review skills

`skills/test-audit/SKILL.md` accepts optional scope and `--fix`. Keep report-only behavior as the default, independently derived expected results, comparable timing evidence, and preservation of useful coverage. Fix mode changes confirmed test defects and setup, and reports product defects separately.

`skills/edge-case-review/SKILL.md` accepts a plan, diff, files, or workflow. It requests one bounded read-only Neon review, then requires independent verification and explicit disposition of candidates. Missing model access must not become an unreported substitution. Host Neon notes are optional and must not become a prerequisite. Skills must not name a personal model version, effort default, or local file path; hosts supply those through their own model guidance.

## Moved skill

`performance-boost` moved to `pi-skill-performance-boost` in 0.2.0, the release that converted this package to skills, and became model-invocable there; its contract and provenance are in that package's `DEVELOPMENT.md`. Do not re-add it here: two installed skills with the same name would conflict.

## Review alias

`skills/review/SKILL.md` is canonical. `skills/code-review-prompt/` is generated from it: the `SKILL.md` is byte-identical except for its `name:` line and a `description:` prefixed with `Deprecated alias of review; use review.`, and `agents/openai.yaml` is the standard Codex policy. The alias is deprecated but still generated, so `npm test` keeps checking it. The alias exists so the name used since 0.1.8 keeps working. Its original reason, that Pi's Review extension and OMP's native reviewer take `/review` before a prompt template, no longer applies in Pi and OMP because skills are reached under `/skill:`. It can still matter on hosts that start skills with a bare `/<name>`.

The alias replaced the earlier OMP-only `firstpick-review` in 0.1.8. Do not reintroduce that name.

`scripts/sync-skill-aliases.mjs` holds the canonical-to-alias map. After editing the canonical review skill, regenerate the alias:

```bash
npm run sync:aliases
npm test
```

Do not edit the generated alias independently. The Git and PR, release-docs, and agent-memory skill packages use the same script shape with their own maps. Only this package and Git and PR currently add the deprecation prefix to alias descriptions.

## Validation

From the package directory:

```bash
npm test
npm pack --dry-run --json
```

`npm test` runs `node scripts/sync-skill-aliases.mjs --check`, and `prepack` runs `npm test`. The check fails when:

- an alias is missing or differs from its canonical skill anywhere other than the `name:` line and the deprecation prefix of its `description:`;
- a skill's frontmatter `name` does not match its folder, or `description` is missing;
- `disable-model-invocation: true` is missing;
- `agents/openai.yaml` differs from the exact Codex policy text;
- a `$ARGUMENTS`, `$@`, `$N`, or `${...}` placeholder remains;
- `package.json` `pi` is not `{"skills":["./skills"]}` or `files` does not include `skills`.

Confirm that every skill folder, the alias, the script, and all three documentation layers appear in the pack output. There are no runtime or first-party dependencies to update.

For contributor testing in Pi, install from the repository root into an isolated Pi home:

```bash
pi install ./pi-package-prompts-code-workflows
```

The user-level OMP link and checkout lifetime are documented in [TECHNICAL.md](TECHNICAL.md).

## Skill delivery verification

To confirm a host loads a skill and passes its input, start one skill with an argument in each host and check that the result reflects the argument. On 2026-12-07 on Linux, `release-new 9.9.9` from the release-docs package produced the path `dev/RELEASES/RELEASE_v9.9.9.md` in Claude Code, Codex, Pi, OMP, and Antigravity. That run used live hosts rather than isolated homes. It proves loading and argument delivery, not model compliance with the workflow.

For repeat checks, prefer disposable homes and a skill that only writes a local file. Avoid skills with external effects, such as `implement`, which pushes and opens a pull request. When changing a skill body, compare it with the previous Git revision to catch accidental policy changes.
