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

Each native tool invocation writes `repo-explorer-effectiveness-<timestamp>-<repo-key>.md` under the user state directory (`$XDG_STATE_HOME/pi-repo-explorer/reports` on Linux, `~/Library/Application Support/pi-repo-explorer/reports` on macOS, `%LOCALAPPDATA%\pi-repo-explorer\reports` on Windows, or `REPO_EXPLORER_REPORT_DIR` / `$PI_AGENT_DIR/state/repo-explorer/reports`). Reports include tracking metadata, improvement signals, candidates, omitted counts, and manual downstream-feedback placeholders. To create a rollup improvement file from all reports:

```bash
python3 skills/repo-explorer/scripts/summarize_effectiveness_reports.py \
  --output /tmp/repo-explorer-effectiveness-summary.md
```

Pass `--reports-dir <dir>` to summarize reports from a custom or legacy directory.

## Additional implementation details

- Adds the `repo-explorer` skill to Pi's skill library.
- Adds the `repo_explorer_explore` tool for cached, validated, compact repository exploration.
- Guides agents to invoke the skill/tool before modifying unfamiliar codebases, answering where/how something is implemented, tracing dependencies, mapping repo structure, or planning changes.
- Bundles `skills/repo-explorer/SKILL.md`, `extensions/repo-explorer.ts`, and supporting scripts/tests.

The bundled Python scripts implement the native tool's indexing, extraction, validation, benchmark, and effectiveness-report support. Agents run them directly where the native tool does not exist, or to diagnose a native-tool failure. The target repository can be any readable local directory; native index state is stored under Pi's agent state directory.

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

## Handoff format

`extract_explorer_handoff.py` writes this structure and `validate_handoff.py` checks it. All fields are required unless marked optional.

```json
{
  "schema_version": "1.0",
  "explorer": "pathfinder",
  "timestamp": "ISO-8601",
  "request": {
    "goal": "string — restated goal from caller",
    "target_paths": ["string"],
    "depth": "shallow | standard | deep"
  },
  "index_info": {
    "index_path": "string — path to persistent index used",
    "index_age_seconds": "number — seconds since last refresh",
    "files_indexed": "number — total files in index"
  },
  "task_understanding": "string — 1-3 sentences: what the caller needs and why, as understood by the explorer",
  "key_files": [
    {
      "path": "string — absolute path",
      "role": "string — why this file matters (entry point, config, core module, test, etc.)",
      "language": "string — file language/type",
      "lines": "number — total lines in file",
      "relevance": "high | medium",
      "confidence": "high | medium | low",
      "confidence_reason": "string — why this confidence level was assigned"
    }
  ],
  "relevant_symbols": [
    {
      "name": "string — function, class, type, or constant name",
      "kind": "function | class | type | constant | module | trait | interface",
      "file": "string — absolute path",
      "line_start": "number",
      "line_end": "number",
      "why": "string — why this symbol matters for the goal",
      "confidence": "high | medium | low",
      "confidence_reason": "string — why this confidence level was assigned"
    }
  ],
  "dependency_map": [
    {
      "source": "string — module or file that depends",
      "target": "string — module or file it depends on",
      "kind": "import | call | config | build"
    }
  ],
  "risks_and_unknowns": [
    {
      "description": "string — what is risky or unknown",
      "severity": "high | medium | low",
      "affected_files": ["string — paths"]
    }
  ],
  "next_actions_for_caller": [
    {
      "action": "string — concrete next step the caller should take",
      "target_agent": "string | null — which agent should handle it (null = caller themselves)",
      "priority": "high | medium | low"
    }
  ],
  "evidence": [
    {
      "file": "string — absolute path",
      "line_start": "number",
      "line_end": "number",
      "snippet": "string — relevant code (max 20 lines)",
      "context": "string — why this snippet is included",
      "confidence": "high | medium | low",
      "confidence_reason": "string — why this confidence level was assigned"
    }
  ],
  "errors": [
    {
      "code": "string — error code (insufficient_scope | index_stale | no_match | redacted_secret | budget_exceeded)",
      "message": "string — human-readable explanation"
    }
  ],
  "omitted": {
    "key_files": "optional number — ranked file candidates omitted by budget",
    "relevant_symbols": "optional number — ranked symbol candidates omitted by budget/diversity caps",
    "dependency_map": "optional number — dependency edges omitted by budget",
    "evidence": "optional number — evidence snippets omitted by budget or because evidence was not requested",
    "reasons": ["optional strings such as budget, symbol-diversity, user-did-not-request-evidence"]
  },
  "explorer_limitations": [
    {
      "code": "optional string — machine-readable limitation code, e.g. dependency_trace_empty",
      "message": "optional string — human-readable limitation",
      "severity": "optional high | medium | low"
    }
  ]
}
```

### Hard limits

The validator enforces these limits:

| Field | Max Items | Notes |
|---|---|---|
| `key_files` | 25 | Prioritize by relevance to goal |
| `relevant_symbols` | 30 | Include only symbols the caller will need |
| `dependency_map` | 20 | Focus on goal-relevant dependency chains |
| `evidence` | 15 | Each snippet max 20 lines |
| `risks_and_unknowns` | 10 | Only substantive risks, not trivial warnings |
| `next_actions_for_caller` | 8 | Actionable and specific |

If raw exploration yields more items than the active budget or hard limit, rank by relevance to the stated goal, keep only the top items, and record counts/reasons in top-level `omitted` metadata. Use `budget_exceeded` only for legacy compatibility or when truncation itself prevents a useful handoff; ordinary bounded omission is not an explorer error.

### Redaction

Before returning the handoff, scan all string fields for:
- API keys, tokens, passwords (patterns: `sk-`, `ghp_`, `AKIA`, `Bearer`, `token=`, password-like strings)
- Connection strings with credentials
- Private key material

Replace any matches with `[REDACTED]` and add a `redacted_secret` error entry.

### Error codes

| Code | When |
|---|---|
| `insufficient_scope` | Target path doesn't exist or is inaccessible |
| `index_stale` | Index is older than 24 hours; results may be outdated |
| `no_match` | No files or symbols match the exploration goal |
| `redacted_secret` | Sensitive values were found and redacted |
| `budget_exceeded` | Legacy/blocking truncation case; ordinary bounded omission should be recorded in `omitted` instead |

## OMP compatibility verification

The existing `pi` manifest supplies both skills and extensions to OMP 19.2.1 through its manifest fallback. There is no separate OMP adapter. Preserve the instruction, script, reference, native-tool and Pi registration bytes when changing packaging or host documentation. No first-party runtime dependencies are declared.

From this package directory, run existing tests with the host build launcher:

```bash
python3 -m unittest discover -s skills/repo-explorer/tests
npm pack --dry-run --json --ignore-scripts
```

The real archive must include the guides, native extension, skill, improvement notes, every helper and the test corpus. The corpus includes six archived decoy documents required by the existing benchmark test; a local Git ignore exception keeps them in version control. npm omits Git ignore files from archives, so compare all shipped files and explicitly record those contributor-only exclusions. Extract an actual `npm pack` archive into disposable NVMe scratch, compare each member with its source bytes, and run the same test suite there. The test corpus is shipped, so archive tests are supported.

For host checks, use an allowlisted environment with disposable HOME, XDG directories and two workspaces. Link the retained package once with `omp plugin link /absolute/package`, then use fresh OMP processes in both workspaces to read `skill://repo-explorer`. Assert the complete body and independent native-first and safety passages, then read bundled resources through the reported skill path. Repeat against the extracted final archive.

Exercise the native tool against a disposable repository through real OMP's extension execution API, checking the validated handoff, bounded evidence and local effectiveness report. Use Pi RPC discovery and the same fixture operation as the regression check. Keep generated reports in disposable package copies. No live provider call is needed. Record exact commands, environments, exit codes, source/archive hashes and raw PTY bytes. Capture actual OMP output with the repository's xterm.js renderer in headless Chromium. These checks establish delivery and deterministic tool execution, not model adherence.
