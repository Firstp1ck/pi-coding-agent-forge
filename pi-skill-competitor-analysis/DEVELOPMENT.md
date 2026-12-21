# Development guide: Competitor Analysis

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `competitor-analysis` skill to Pi's skill library.
- Guides agents to invoke the skill when comparing competing products, services, libraries, tools, vendors, or approaches for market/product positioning, feature matrices, strategic trade-offs, pricing, adoption, or differentiation.
- Bundles `skills/competitor-analysis/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Verify OMP delivery

With OMP 19.2.1, use an isolated HOME, XDG configuration and workspace. Link the checkout with `omp plugin link /path/to/pi-skill-competitor-analysis`, then run `omp read skill://competitor-analysis` and check that the separation of product facts and market statements and the rules for prices and unknown features are delivered. This checks instruction delivery, not model compliance.
