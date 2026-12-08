# Development guide: Performance Boost

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contract

The `pi.skills` entry discovers `skills/performance-boost/SKILL.md`. The skill is model-invocable: it has no `disable-model-invocation` and no Codex `agents/openai.yaml` policy. `references/profiling.md` holds the stack-specific profiler tables, the criterion benchmark template, the Big-O table, per-stack optimization patterns, the trade-off template, and the "when not to optimize" list. The npm archive must include the whole `skills` directory, all three guides, the manifest, and the license. There are no runtime dependencies.

## Provenance

Version 0.1.0 merged two skills:

- `pi-package-prompts-code-workflows/skills/performance-boost` (unreleased skill conversion; npm 0.1.9 shipped it as a prompt template): its six-step ambitious workflow and final report are kept as the "Ambitious speedup" mode. Gemini Neon is now limited to that mode, which runs only when the user names the skill or asks for a major multi-x speedup.
- `pi-skill-performance-optimizer` (0.1.6, kept in the repository as deprecated): its five-step investigation became the default "Diagnose and advise" mode and its tables moved to `references/profiling.md`. Dropped on purpose: logging findings to `MEMORY.md`, running profilers without asking, the "< 25" cyclomatic and data-flow complexity quota with its refactoring-advisor handoff, and the `_Arc skill_` footer.

## Tests

```bash
t3-build npm --prefix pi-skill-performance-boost test
t3-build npm pack --dry-run --json --ignore-scripts ./pi-skill-performance-boost
git diff --check -- pi-skill-performance-boost
```

`skills/performance-boost/tests/test_skill_contract.py` checks that the skill stays model-invocable, that Neon appears only in the ambitious mode, that the ambitious workflow keeps its measurement contract, that the profiling reference is linked and complete, that the dropped policies do not return, and that relative links and fences in the skill and guides are valid. Instruction tests do not establish model compliance or optimization quality.
