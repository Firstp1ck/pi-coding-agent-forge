# Development guide: Deep Research

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Method selection

The host discovers `deep-research` from the frontmatter in [SKILL.md](skills/deep-research/SKILL.md). The agent infers the method from the requested outcome. The description also appears in the package manifest. No command parser or additional service is required.

- [Community research](skills/deep-research/references/SOCIAL.md) guides the agent through discovery, reading public pages and comments, grouping related reports and ranking independent discussions. The agent uses available retrieval tools. The package supplies no platform credentials or dedicated crawler.
- [Scientific research](skills/deep-research/references/SCIENTIFIC.md) defines the input formats, evidence tiers and decision rules. The Python runner consumes pre-collected inputs. It does not fetch sources.
- Engineering checks use primary sources directly or Research Orchestration. In a mixed answer, keep the discussion counts separate from the scientific agreement ratio and explain which evidence supports each conclusion.

## Package contents

The skill bundles policy, JSON Schema, tests, fixtures, and a runner script. It does not ship initialized run state.

Bundled layout:

```text
skills/deep-research/
  SKILL.md
  policy.json
  output-schema.json
  references/SOCIAL.md
  references/SCIENTIFIC.md
  references/RUNNER.md
  scripts/run_deep_research.py
  tests/test_determinism.py
  tests/fixtures/
```

Runtime initialization and execution live in the skill-local [runner reference](skills/deep-research/references/RUNNER.md), so a copied skill folder remains self-contained. The runner creates a missing state file. Concurrent investigations must not share mutable state.

`evidence_errors` rejects sources without a boolean `supports_claim`, unknown tiers and unknown claim IDs with exit 1. Earlier versions counted a missing appraisal as support. Duplicates are removed per claim by normalized title and year, so a journal page and a PubMed entry count once and one study can still inform two claims. Without peer-reviewed sources, `partially_supported` also needs the normal agreement threshold.

The runner’s `validate_output` function performs lightweight checks for selected required fields, ID syntax, verdict values, and key nested fields. It does not implement full JSON Schema Draft-07 validation. Classification and ordering are stable for equivalent normalized evidence and state. Reproducibility tests normalize time-varying IDs and timestamps before comparing semantic output.

## Verification

```bash
python3 skills/deep-research/tests/test_determinism.py
npm pack --dry-run --json
```

From the repository root, run `node dev/scripts/validate-skill-routing-fixtures.mjs --skill-root pi-skill-deep-research/skills`. This checks fixture format and coverage. To evaluate actual routing, try the example prompts from the repository's `tests/routing/deep-research.json` in a fresh session without naming a skill.

1. Ask what developers criticize most about GitHub's website, APIs and `gh`. Check for separate searches across sites, original replies and coverage gaps for each area. An official response should add context without increasing the user count.
2. Check the ranking with one report reposted twice, another theme in two independent discussions, and a staff response. The second theme should lead two to one. With only search snippets available, expect no ranking.
3. Ask about the documented behavior of `gh pr list`, then ask which user complaints about it are still reproducible. Expect engineering evidence alone for the first and separate community and engineering findings for the second. Only the scientific prompts should require runner setup.

For OMP 19.2.1, verify delivery in an isolated home and workspace by linking the checkout with `omp plugin link /path/to/pi-skill-deep-research`, then running `omp read skill://deep-research`. Check the delivered instructions and that the packaged method references resolve. Delivery does not prove model compliance.

Normal skill use has no package-specific user configuration. Manual runner use requires the input files described above.
