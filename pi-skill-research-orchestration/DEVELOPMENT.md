# Development guide: Research Orchestration

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `research-orchestration` skill to Pi's skill library.
- Covers narrow engineering investigations and broad research, with source authority chosen according to the claim. No host workspace or mandatory background agent is required.
- Bundles `skills/research-orchestration/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Preserved package internals

The skill handles direct engineering investigations and broader multi-facet research with claim-appropriate primary sources. Specialized comparison or paper-summary skills remain optional alternatives when they better match the task.

## Install

```bash
pi install npm:@firstpick/pi-skill-research-orchestration
```

## Configuration

No required configuration.

## Bundled helper scripts

This package ships the `research-orchestration` skill plus its scout helper scripts:

```text
skills/research-orchestration/
  SKILL.md
  scripts/
    README.md
    policy.json
    scout_query_plan.py
    scout_normalize_sources.py
    scout_evidence_bundle.py
    scout_citation_audit.py
    _lib/
      normalize.py
```

Run the examples below from `skills/research-orchestration/`, or use absolute script paths. By default, scripts resolve `policy.json` beside the script, independently of the working directory; pass `--policy /path/to/policy.json` to override.

The helper scripts remain optional. Their structural citation check does not inspect semantic source support. The skill no longer requires private workspace instructions or automatically appends research history; authorized artifacts follow the target repository's convention.

Examples:

```bash
python3 ./scripts/scout_query_plan.py --topic "local-first AI notes" --task-class standard -o query-plan.json
python3 ./scripts/scout_normalize_sources.py --input sources.json -o normalized-sources.json
python3 ./scripts/scout_evidence_bundle.py --input fetch-records.jsonl -o evidence_bundle.json
python3 ./scripts/scout_citation_audit.py --report final-report.json
```

## Helper interfaces

The package exposes no top-level CLI or model tool. The four Python helper CLIs documented above are contributor/integration entry points.

## Host compatibility verification

Pi and OMP 19.2.1 use the existing `pi.skills` manifest. Keep the skill, helper reference, policy, and Python scripts byte-for-byte unchanged for this compatibility update. There are no runtime dependencies, shipped tests, or fixture requirements. The archive must include the full `skills` directory, all three guides, manifest, and license.

Run checks through `t3-build` with disposable HOME, XDG directories, and workspaces, an environment allowlist, NVMe-backed TMPDIR, and `PYTHONDONTWRITEBYTECODE=1`. Do not inherit live authentication, provider settings, sessions, or memory. Run packaging from an empty scratch directory so archives stay outside the checkout.

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-research-orchestration
omp read skill://research-orchestration
omp read skill://research-orchestration/scripts/README.md
pi --version
pi install /absolute/path/to/pi-skill-research-orchestration
printf '%s\n' '{"type":"get_commands","id":"research-orchestration-discovery"}' | pi --mode rpc --no-session
npm pack --dry-run --json --ignore-scripts /absolute/path/to/pi-skill-research-orchestration
npm pack --json --ignore-scripts /absolute/path/to/pi-skill-research-orchestration
```

Require OMP 19.2.1 and compare its complete delivered skill with source. Independently assert the engineering source-authority passage and the authorization/storage safety passage. Read every supporting resource through the linked skill path. Repeat the complete skill read from another disposable project in a fresh process with the same disposable HOME to verify user-level scope. Require Pi's RPC command catalog to include `skill:research-orchestration` with source `skill`.

No package test suite exists. Check all four helpers with `--help` and synthetic local inputs through the actual OMP link, then repeat against the extracted final archive. Verify that the citation helper accepts a known source ID and rejects a missing citation. Keep helper outputs in scratch. These checks process supplied fixtures only; they do not run research, fetch sources, or delegate.

Compare every final archive file with source bytes, including `policy.json` and `_lib/normalize.py`, and require every packaged resource and guide. Check Markdown relative links, balanced fences, and `git diff --check -- pi-skill-research-orchestration`. Preserve baseline policy/resource hashes as an independent check.

Capture genuine OMP PTY output and render it with pinned xterm.js 6.0.0 in headless Chromium. Retain and inspect PNGs alongside raw bytes, exact commands, working directories, allowlisted environments, statuses, source/tree/archive hashes, failures, and artifact hashes. These checks establish instruction delivery, discovery, and local helper behavior. They do not establish model compliance or research quality.

## Example view

```text
User: Research a platform decision across security, cost, developer experience, and operations. Merge the evidence and audit the final citations.
Agent: Splits the investigation into bounded facets, closes material gaps, and produces one cited synthesis.
```
