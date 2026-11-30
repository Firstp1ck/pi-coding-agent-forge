# Technical reference: Research Orchestration

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-research-orchestration
```

The workflow uses available source-reading, search, and retrieval tools under the active host policy. It requires no private workspace files or particular delegation integration. If tools or sources are unavailable, provide material directly and keep the resulting evidence limits explicit.

## OMP compatibility and first use

The packaged instructions support Pi and OMP. Local linking and instruction delivery were verified with Pi 1.6.0 and OMP 19.2.1 on Linux. No OMP-specific dependency or configuration is required.

```bash
omp plugin link /absolute/path/to/pi-skill-research-orchestration
omp read skill://research-orchestration
```

The link is stored at user level and applies across projects. Keep the checkout at its linked path. Start a fresh OMP session after linking or updating it. In another project, start a fresh session and ask OMP to load `research-orchestration` before giving your question, source material, and output boundaries.

The read command displays instructions without doing research, contacting a model, or granting permission to delegate. Instruction delivery does not prove that a model follows the workflow. Research still depends on your available tools, sources, permissions, and model access. The optional local helpers require Python 3 and do not retrieve sources or call a model.

If OMP cannot find the skill, check that the checkout still exists, repeat the link using its absolute path, and retry the read in a fresh process. If the read succeeds but an existing session lacks the skill, restart that session. Pi installation remains independent of OMP linking.

## When to use it

Use this skill for engineering documentation/API questions and broad investigations needing multiple evidence passes or a citation audit. A narrow lookup stays a direct, bounded pass. More specialized comparison or paper-summary skills can be used when available and a better fit.

## What to provide

- The decision or final report the research should support
- The major questions that must be answered
- Required source quality and date range
- Geographic, legal, scientific, or product boundaries
- The acceptable level of remaining uncertainty

## What the result includes

- A research plan split into distinct claims
- Combined evidence without duplicate source work
- Follow-up work for missing or weak evidence
- A final source and citation check
- A synthesis that keeps disagreements and uncertainty visible

## Storage and limitations

Results stay in the conversation unless you requested a saved artifact or the active authorized workflow requires one. Saved artifacts use existing repository conventions. The workflow does not automatically write global memory or research history.

A broad workflow can still be limited by unavailable tools and inaccessible or weak sources. Source review checks whether material supports the stated claim. Structural citation checks establish only that references are present, not that the source is correct or entails the claim.

The packaged helper scripts and their file formats are contributor information documented in `DEVELOPMENT.md`.
