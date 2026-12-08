# Technology selection

Evaluate and compare technologies for a specific use case: libraries, frameworks, tools, platforms, models, databases, APIs, or architectures.

If the requester provides a fixed output contract, keep this evaluation process but deliver the final result in the requested structure instead of the default Markdown sections below.

## Depth and sources per candidate

| Depth | When to use | Minimum distinct sources per candidate |
|-------|-------------|----------------------------------------|
| **Standard** | Typical pick-one or compare-a-few decision | **≥ 3** (e.g. official docs + registry + one independent benchmark or reputable article) |
| **Deep** | High impact, contentious options, or regulatory/security-sensitive choice | **≥ 8** across docs, issues, benchmarks, adoption signals, and primary references |

If sources fall short, say so explicitly under each candidate and in the recommendation. Do not pad with duplicate pages from the same site.

## Parallel evaluation

- After Step 2, **plan one stream per candidate** (or per evaluation axis if that needs fewer round-trips: e.g. all “license + maintenance” queries in one batch, then all “performance” queries).
- Run streams **in parallel** when the runtime allows: batch search and fetch calls per candidate rather than finishing A completely before starting B.
- **Merge only in Step 4.** Scoring tables and narrative per candidate should be complete before the side-by-side comparison; resolve contradictions during the merge.

## Evaluation criteria

Score each technology on these dimensions (1–5 scale):

| Criterion | What to assess |
|---|---|
| Fitness for purpose | Does it solve the actual problem? How well? |
| Maturity | Stable releases, battle-tested, production users |
| Ecosystem | Documentation, community, plugins/extensions, examples |
| Maintenance health | Recent commits, release cadence, maintainer count |
| Performance | Benchmarks, known performance characteristics |
| API quality | Ergonomics, type safety, error handling, learning curve |
| Integration | Compatibility with the current stack (for example Rust, TypeScript, Python) |
| License | OSS license compatibility, commercial restrictions |

## Process

### Step 1 — Define the decision

What exactly is being chosen? What problem does it solve?

```markdown
**Decision:** Which [category] to use for [purpose] in [project/context]
**Constraints:** [Must support X, must be OSS, must work with Y]
**Current approach:** [What is used now, if anything]
```

### Step 2 — Identify candidates

- Search package registries (crates.io, npm, PyPI).
- Check “awesome-*” lists on GitHub.
- Search for comparison posts and benchmarks.
- Check official documentation recommendations.

### Step 3 — Evaluate each candidate (parallel streams)

For each candidate, produce the block below. Gather evidence **in parallel** across candidates (see Parallel evaluation), then fill each block before Step 4.

```markdown
### [Library Name]

**Version:** X.Y.Z | **License:** MIT | **Stars:** 5.2k | **Last release:** 2026-01-15

**Scores:**
| Criterion | Score | Notes |
|---|---|---|
| Fitness | 4/5 | Covers 90% of use case, missing X |
| Maturity | 5/5 | v3.x, used by [notable projects] |
| Ecosystem | 3/5 | Good docs, small community |
| Maintenance | 4/5 | Monthly releases, 3 maintainers |
| Performance | 4/5 | [benchmark reference] |
| API quality | 5/5 | Excellent types, good error handling |
| Integration | 4/5 | Works with our stack, minor adaptation needed |
| License | 5/5 | MIT, no restrictions |

**Strengths:** [What it does well]
**Weaknesses:** [Where it falls short]
**Risk factors:** [Maintenance, breaking changes, vendor lock-in]
```

### Step 4 — Compare (merge)

Synthesize the parallel streams into one view with a side-by-side comparison table:

```markdown
| Criterion | Option A | Option B | Option C |
|---|---|---|---|
| Fitness | 4/5 | 3/5 | 5/5 |
| Maturity | 5/5 | 4/5 | 2/5 |
| ... | ... | ... | ... |
| **Total** | **33/40** | **28/40** | **30/40** |
```

### Step 5 — Recommend

```markdown
## Recommendation

**Pick: [Option A]**

**Rationale:** [Why this is the best fit given the constraints]
**Trade-offs:** [What is given up by not choosing the alternatives]
**Migration path:** [If switching from the current approach, what is involved]
**Risk mitigation:** [How to handle the identified risks]
```
