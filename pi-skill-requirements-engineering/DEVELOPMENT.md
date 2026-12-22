# Development guide: Requirements engineering

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/requirements-engineering/SKILL.md` contains routing, the problem/requirement/solution separation, evidence and approval boundaries, guidance for five situations, the requirement format, saving rules, and the questionnaire note. It tells the model to answer in the user's language.
- `skills/requirements-engineering/scripts/check_requirements.py` parses `ID: REQ-1` blocks and `## REQ-1` headings and prints findings as JSON. The example in `SKILL.md` and the register in `RECORDS.md` use the field names it reads. Change them together.
- `skills/requirements-engineering/references/GLOSSARY.md` contains concise source-grounded terms and separate skill-specific working language.
- `skills/requirements-engineering/references/RECORDS.md` contains adaptable project-record and plan-step templates.
- `skills/requirements-engineering/references/WORKING-DOCUMENTS.md` contains method selection, draft document templates, readiness checks, and review guidance.
- `skills/requirements-engineering/references/EXAMPLES.md` contains four fictional end-to-end teaching and evaluation scenarios.
- `skills/requirements-engineering/references/DOMAIN-MODELING.md` adds project terminology and selective ADR guidance; it is not attributed to the IU method source.

`README.md`, `TECHNICAL.md`, and `DEVELOPMENT.md` are included in the npm tarball so their relative navigation links work after packaging. The source PDF is excluded. The package has no runtime dependencies.

## Design contract

The skill covers five situations: preparation, live elicitation, evaluation of notes or documents, alignment and conflict resolution, and change of an agreed requirement. They can switch mid-conversation. Every response ends with a concrete next step naming who acts and what makes it done.

Every documented requirement links to a problem entry (`P-<number>`). Solution proposals are recorded but traced back to their problem before becoming requirements.

Evidence and authority states remain separate: stakeholder statement, document claim, code observation, and model inference; draft, completed activity, interpretation, and participant-confirmed summary; content readiness, agreement, implementation approval, and implementation evidence. The requirement template carries separate `Status`, `Agreed by`, and `Approved for implementation` fields for this reason. The agent may propose priorities but never sets them.

Ambiguous continuation choices are listed and resolved; explicit selections are honored without a second selection gate. Recency alone never chooses a plan, and continuation does not approve changes to agreed material. Bounded, read-only project discovery precedes questions when working in a project directory. One canonical requirement register or an established tracker is used. Changes to agreed material require a change preview and confirmation from the responsible authority. Failed reads, writes, or optional integrations result in an honest limitation and next action, never fabricated state.

Versions up to 0.1.0 used a nine-step workflow with a mandatory plan-confirmation gate and an optional, plan-linked Grill Me interview. The mode-based skill replaced it. Grill Me integration was removed deliberately; the contract test asserts its absence. The original four reference files were kept and stripped of Grill Me content. The additional DOMAIN-MODELING reference supports project terminology and selective ADRs without restoring an external interview dependency.

## Source basis

The method and glossary guidance paraphrases:

> IU Internationale Hochschule. *Requirements Engineering*. IREN01, version 003-2023-0817. PDF pages 14-20, 24-35, 38-52, 58-68, 101-102, and 120-149.

Page numbers refer to the PDF, not printed footer numbers. The package must not include the PDF or large excerpts. Preserve source identity and page citations when changing source-derived guidance. Mark workflow terms introduced by this skill instead of attributing them to the source.

## Maintenance boundaries

Review `SKILL.md`, the references, `tests/contracts.test.mjs`, and the scenario fixtures together when changing routing, modes, record states, approval boundaries, or completion outcomes. Keep the long templates in references so normal invocation does not load them unless needed.

Do not add a fixed phase order. The source describes elicitation, documentation, review, alignment, and management as recurring work shaped by the project situation. Do not add a universal requirements template or automatic authority assumptions.

Package creation does not authorize installation, enablement, publication, contact with stakeholders, or writes to another project. Those are separate user decisions.

## Verification

From a source checkout with Node.js 18 or later and npm, run:

```bash
npm test
npm pack --dry-run --json
```

`tests/check-requirements.test.mjs` runs the register check on clean and defective input. `tests/contracts.test.mjs` checks fixture structure, negative mutations, routing examples, package resources, local links, fences, and the dry-run archive. Tests and scenario fixtures are contributor resources in the source checkout, not included in the npm archive. `tests/scenarios/README.md` documents the semantic evaluation procedure for the 38 inputs and their separate rubrics. The contract test also asserts key safety sentences in `SKILL.md`; update those assertions when rewording them. Static test counts do not measure conversational coverage.

For version 0.1.0, the installed Pi skill loader was also exercised directly against this package and returned one skill with no diagnostics. This checks discovery, not interactive invocation. Transcript simulations inspect answer quality without live project writes or questionnaire dialogs. `tests/scenarios/EVALUATION.md` records evaluations of the 0.1.0 skill only, including live persistence, update, write-failure, and questionnaire checks run on 2026-09-26. The mode-based skill has not been model-evaluated yet.

From the repository root:

```bash
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```

Also inspect the dry-run file list, resolve every local Markdown link, check balanced fences, and confirm that no PDF or runtime dependency is bundled. Model-run scenario checks must evaluate behavior and source attribution rather than exact prose. An unavailable interactive UI or model evaluator is a named omission, not a pass.

## Domain modeling and routing maintenance

`references/DOMAIN-MODELING.md` is an optional branch for disputed terminology and consequential decisions; it preserves the original source citations and separates additional workflow guidance from source-derived method. Routing fixtures use `should_trigger` and `should_not_trigger`, matching the skill evaluator. The selected-plan scenario covers explicit continuation without redundant confirmation. Historical model evaluation records do not validate this revision.

## OMP compatibility verification

OMP 19.2.1 uses the existing `pi.skills` manifest fallback. Preserve that entry and every skill, reference, routing, scenario, and rubric byte for this compatibility-only change. The five references and all three guides ship in the archive. The source-only contract suite intentionally does not ship; it needs the scenario inputs, rubrics, and routing fixtures in the source checkout. Do not run `npm test` from the extracted archive or describe that absent suite as passing. No build step is needed.

Run fixture, host, pack, install, and headless rendering checks through `~/.local/bin/t3-build`. Use the launcher's NVMe `TMPDIR`, retained disposable scratch, isolated HOME/XDG directories, two empty project directories, and an environment allowlist without inherited provider or authentication variables. Do not read live settings, sessions, or memory. For example, run this shell through the launcher from the repository root:

```bash
PACKAGE="$PWD/pi-skill-requirements-engineering"
SCRATCH=$(mktemp -d)
mkdir -p "$SCRATCH/home" "$SCRATCH/project-a" "$SCRATCH/project-b"
env -i HOME="$SCRATCH/home" \
  XDG_CONFIG_HOME="$SCRATCH/home/.config" \
  XDG_CACHE_HOME="$SCRATCH/home/.cache" \
  XDG_DATA_HOME="$SCRATCH/home/.local/share" \
  TMPDIR="$TMPDIR" PATH="/home/firstpick/.local/bin:/home/firstpick/.npm-global/bin:/usr/bin:/bin" \
  TERM=dumb LANG=C.UTF-8 PYTHONDONTWRITEBYTECODE=1 \
  PACKAGE="$PACKAGE" SCRATCH="$SCRATCH" bash --noprofile --norc <<'VERIFY'
set -eu
cd "$PACKAGE"
npm test
npm pack --dry-run --json --ignore-scripts
cd "$SCRATCH/project-a"
omp --version
omp plugin link "$PACKAGE"
omp read skill://requirements-engineering > "$SCRATCH/omp-a.txt"
cd "$SCRATCH/project-b"
omp read skill://requirements-engineering > "$SCRATCH/omp-b.txt"
pi --version
pi install "$PACKAGE"
printf '%s\n' '{"type":"get_commands","id":"requirements-discovery"}' | pi --mode rpc --no-session > "$SCRATCH/pi-commands.jsonl"
npm pack --json --ignore-scripts "$PACKAGE"
VERIFY
```

Assert both OMP reads contain the complete skill body. Independently check the prohibition on inventing stakeholder confirmations and the requirement for responsible-person confirmation before changing agreed requirements. Read all five references through the actual linked OMP resource paths and compare complete contents. Check that Pi RPC successfully discovers `skill:requirements-engineering` with source `skill`.

Extract the final-version archive outside the checkout. Compare every archived file byte-for-byte with source and verify its exact resource list, local Markdown links, balanced fences, license, guides, and version. Repeat real OMP linking, complete skill/reference delivery and cross-project reads against the extracted package, then repeat Pi discovery. Compare protected-content SHA-256 hashes with the pre-change revision.

Capture genuine OMP PTY output, preserving raw bytes, exact commands, cwd, allowlisted environment, exit codes, errors, source hashes, package tree, archive hash, and artifact hashes. Render through the repository's pinned xterm.js 6.0.0 renderer with headless Chromium and inspect the PNGs. Screenshots demonstrate instruction delivery only. No scenario-model evaluations or external inference are authorized by this compatibility work.
