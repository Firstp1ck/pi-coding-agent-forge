# Development guide: Repo Explorer

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Benchmark

From this package directory, run:

```bash
python3 skills/repo-explorer/scripts/benchmark_bash_usage.py \
  --json-out /tmp/repo-explorer-benchmark.json \
  --markdown-out /tmp/repo-explorer-benchmark.md
```

The benchmark is a deterministic executed strategy replay and event ledger over the bundled fixture corpus. It is not live/stochastic LLM telemetry and does not measure prompt adherence. Legacy and native-first independently execute the real refresh/build/extract/validate helpers in isolated caches; validated handoff contents and bounded adapter observations determine which required facts were retrieved. The event ledger separately models agent-visible attribution: legacy helper stages count as model-issued Bash, the native call counts as one model-visible `repo_explorer_explore` event, and native helper subprocesses are recorded as `model_issued: false` internal events and excluded from Bash counts.

Read `reduction.baseline_bash_calls` and `improved_bash_calls` as those modeled model-visible counts. Native follow-up is limited to an evidence `read` when the handoff explicitly omitted evidence for an already discovered file; inspect each strategy's `fallback_categories` and `events` for the gap, adapter result, exit code, and model/internal visibility. The reduction passes only when both strategies have valid handoffs, 100% final required-fact coverage, and 100% direct non-evidence coverage. `corpus_config_id` identifies the corpus digest, reduction threshold, and strategy versions; `result_content_digest_sha256` hashes the normalized result content.

## Effectiveness tracking

Each native tool invocation writes `skills/repo-explorer/repo-explorer-effectiveness-<timestamp>-<repo-key>.md`. Reports include tracking metadata, improvement signals, candidates, omitted counts, and manual downstream-feedback placeholders. To create a rollup improvement file from all reports:

```bash
python3 skills/repo-explorer/scripts/summarize_effectiveness_reports.py \
  --reports-dir skills/repo-explorer \
  --output skills/repo-explorer/repo-explorer-effectiveness-summary.md
```

## Additional implementation details

- Adds the `repo-explorer` skill to Pi's skill library.
- Adds the `repo_explorer_explore` tool for cached, validated, compact repository exploration.
- Guides agents to invoke the skill/tool before modifying unfamiliar codebases, answering where/how something is implemented, tracing dependencies, mapping repo structure, or planning changes.
- Bundles `skills/repo-explorer/SKILL.md`, `extensions/repo-explorer.ts`, and supporting scripts/tests.

The bundled Python scripts implement the native tool's indexing, extraction, validation, benchmark, and effectiveness-report support. Run them directly only to diagnose a native-tool failure or to execute package development validation. Diagnostic scripts do not constitute a separate routine exploration workflow. The target repository can be any readable local directory; native index state is stored under Pi's agent state directory.

```text
extensions/repo-explorer.ts
skills/repo-explorer/
  SKILL.md
  scripts/
    build_repo_index.py
    benchmark_bash_usage.py
    extract_explorer_handoff.py
    refresh_repo_index.py
    summarize_effectiveness_reports.py
    validate_handoff.py
  tests/
    fixtures/bash-usage-corpus/
```

## OMP compatibility verification

The existing `pi` manifest supplies both skills and extensions to OMP 19.2.1 through its manifest fallback. There is no separate OMP adapter. Preserve the instruction, script, reference, native-tool and Pi registration bytes when changing packaging or host documentation. No first-party runtime dependencies are declared.

From this package directory, run existing tests with the host build launcher:

```bash
t3-build python3 -m unittest discover -s skills/repo-explorer/tests
t3-build npm pack --dry-run --json --ignore-scripts
```

The real archive must include the guides, native extension, skill, improvement notes, every helper and the test corpus. The corpus includes six archived decoy documents required by the existing benchmark test; a local Git ignore exception keeps them in version control. npm omits Git ignore files from archives, so compare all shipped files and explicitly record those contributor-only exclusions. Extract an actual `npm pack` archive into disposable NVMe scratch, compare each member with its source bytes, and run the same test suite there. The test corpus is shipped, so archive tests are supported.

For host checks, use an allowlisted environment with disposable HOME, XDG directories and two workspaces. Link the retained package once with `omp plugin link /absolute/package`, then use fresh OMP processes in both workspaces to read `skill://repo-explorer`. Assert the complete body and independent native-first and safety passages, then read bundled resources through the reported skill path. Repeat against the extracted final archive.

Exercise the native tool against a disposable repository through real OMP's extension execution API, checking the validated handoff, bounded evidence and local effectiveness report. Use Pi RPC discovery and the same fixture operation as the regression check. Keep generated reports in disposable package copies. No live provider call is needed. Record exact commands, environments, exit codes, source/archive hashes and raw PTY bytes. Capture actual OMP output with the repository's xterm.js renderer in headless Chromium. These checks establish delivery and deterministic tool execution, not model adherence.
