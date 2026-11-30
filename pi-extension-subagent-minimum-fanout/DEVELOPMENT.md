# Development guide: Subagent Review Diversity for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Development

```bash
npm test
npm run check
npm run smoke
npm pack --dry-run --json
```

The package-local tests cover conditional prompt injection, preservation of existing instructions, same-provider and same-model fallback, retained static route diagnostics, and launch pass-through for workers, reviewers, workflows, dynamic fanout, aliases, schedules, and malformed input.

## Guidance contract

The extension appends `REVIEWER_DIVERSITY_GUIDANCE` during `before_agent_start` when `subagent` or `subagent_gate` is active, or when OMP supplies an array prompt with active native `task`. Pi string prompts retain their existing applicability. It copies OMP arrays without changing any existing element and appends a separate guidance block. Pi retains the original string prefix and two-newline separator. It preserves the incoming system prompt and registers no `tool_call` blocker. Static declarations cannot establish live provider usability, so provider selection belongs to the parent agent using current evidence and the active feature or project policy.

The guidance selects different providers when suitable alternatives are available, authorized, and unblocked. Otherwise the parent records evidence and continues with the same provider or model in separate fresh-context runs. It must preserve the required read-only review quorum, avoid duplicate live runs, and respect policy restrictions. `subagent_gate` should retain the required success count with `requireDistinctProviders: false` so provider failure does not prevent same-provider fallback. Explicit user or policy exclusions remain binding.

The exported static analysis helpers remain diagnostic utilities for legacy request shapes, not runtime enforcement. Case and thinking suffixes are normalized before provider/model comparison. A reported `violation` or `failure`, including implicit routes, repeated models, or dynamic reviewer fanout, does not block execution and says nothing about provider availability. Workflow scripts are not statically parsed. Independent run completion and quorum evidence remain the parent workflow's responsibility.

## Additional implementation details

Pi discovers `subagent-minimum-fanout.ts` through the package manifest. The historical package name remains unchanged for installation compatibility.


## OMP and Pi host verification

`tests/verify-host.py` runs actual source or unpacked packages against an isolated scripted provider. Run it through `t3-build env -i` in a private `unshare -Urn` namespace with loopback enabled. Pass the package directory, repository root, output directory, host (`omp` or `pi`) and scenario (`task`, `subagent`, `subagent_gate`, `none`, `coexist-before`, or `coexist-after`). Pi uses `subagent`, `subagent_gate`, or `none`.

The fixture retains PTY streams, exact commands and environment, callback input/output blocks and actual provider requests. It asserts complete unchanged context blocks, exact protected guidance, active-tool applicability and conditional-system-prompts coexistence in both extension orders. Only synthetic tools and responses run; no children or live inference are launched. Render retained ANSI frames with the repository’s pinned xterm.js 6.0.0 headless renderer. Delivery assertions and screenshots establish instruction transport, not model compliance or review quality.

Run the package-local regression before the fix to demonstrate failure, then `npm test`, `npm run check` and `npm run smoke` on the final source. Compare the protected constant and every public analysis export against the base revision. Pack the final package, compare each archive member byte-for-byte with source, and repeat actual host delivery from the extracted archive. The shipped guides are README, TECHNICAL and DEVELOPMENT; test fixtures remain repository-only.
