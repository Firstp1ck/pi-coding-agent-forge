# Development guide: HTML Report

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/html-report/SKILL.md` — routing, workflow, safety, and output contract.
- `skills/html-report/assets/starter-template.html` — self-contained report shell demonstrating the design and components.
- `skills/html-report/assets/tabbed-template.html` — optional light-palette shell for independent reading paths and additional reading controls.
- `skills/html-report/references/DESIGN-SYSTEM.md` — canonical visual tokens and components.
- `skills/html-report/references/CONTENT-ARCHITECTURE.md` — overview/table structure and section-navigation or tab selection.
- `skills/html-report/references/VISUAL-DECISIONS.md` — graph, diagram, image, SVG, accessibility, and data-integrity rules.
- `skills/html-report/references/INTERACTION-DESIGN.md` — purposeful interaction and progressive-enhancement guidance.
- `skills/html-report/scripts/validate_report.py` — dependency-free report validator.
- `skills/html-report/examples/frontend-design-example.html` — approved dossier design reference, not a substitute for source evidence.
- `skills/html-report/tests/` — package contracts and report fixtures.
- `tests/routing/html-report.json` — representative model-routing fixtures for repository-level validation.

## Intended routing

Use for complex diagnostics, technical guides, implementation plans, architecture explanations, decision analyses, investigations, and research syntheses **when an HTML artifact is requested**.

Do not route short prose answers, slide decks, application dashboards, landing pages, or non-HTML technology comparisons here.

## Verification

The default template derives its visual system from the approved dossier example. Both use a continuous document; long reports need section links covering every major section or valid accessible tabs. The example carries `data-overview` and `data-visual-kind` metadata for structural validation without changing its visible design. Contract tests validate the example, a resolved starter, missing navigation targets, and the existing tabbed fixtures.

```bash
cd <package-root>
npm test
npm run validate:fixture
```

Validate a generated report from the skill directory:

```bash
python3 ./scripts/validate_report.py <path-to-report.html> --strict
```


## Local host verification

For local Pi development, `pi install <absolute-path-to-package>` remains available. Use a disposable HOME, XDG directories, and workspace for verification so installation cannot touch live host state. Run build, test, packaging, and verification commands through the host's resource limiter where the repository policy requires it.

OMP 19.2.1 reads `pi.skills` when no `omp` manifest is present. Preserve that declaration and the existing skill, references, template, examples, and validator. Link the package in the isolated environment, then inspect delivery with:

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-html-report
omp read skill://html-report
```

Assert the complete instruction body and independently chosen safety and output-contract passages. Read every reference and asset relative to the skill path that OMP reports, and compare bytes with the package. Repeat the read from a second workspace to check user-level scope. Do not infer instruction delivery from link registration alone.

Execute the bundled validator through that reported skill path. The trusted `tests/fixtures/minimal-report.html` must pass strict validation with exit 0. The unresolved `assets/starter-template.html` must fail with exit 1 and a placeholder error. These checks exercise local delivery and execution without a provider or model.

For a Pi regression check, install the local package in an isolated home, request `get_commands` through `pi --mode rpc --no-session`, and assert that the discovered skill command is `skill:html-report`.

From the repository root, validate the routing fixture without reading user settings:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs \
  --skill-root pi-skill-html-report/skills \
  --fixtures pi-skill-html-report/tests/routing
```

This checks fixture structure and coverage, not a model's routing decisions. Ambiguous examples name other skills outside this package, so those explicit-target warnings are expected.

## Package verification

The npm archive must include all three guides, every referenced skill resource, the visual example, contract tests, report fixtures, and the routing fixture required by those tests. Keep the package free of runtime dependencies.

From the package root:

```bash
npm pack --dry-run --json --ignore-scripts
npm pack --json --ignore-scripts --pack-destination <scratch-directory>
```

Extract the archive into scratch space, compare the resources with source, rerun `npm test` and `npm run validate:fixture` there, and repeat isolated OMP linking against the extracted package. Keep raw OMP PTY output, exact commands and exit codes, source and package hashes, and headless terminal screenshots in the repository's ignored readiness evidence directory. Capturing delivery does not prove model compliance, report authorship, or live-provider behavior.
