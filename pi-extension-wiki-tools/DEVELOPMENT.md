# Development guide: Wiki Tools for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Evaluation expectations

Before considering a generated wiki package complete, test accuracy (relevant top search results, correct titles/headings, source-faithful extracts, smoke-test findings), effectiveness (setup/status/smoke-test behavior, missing-docs failure, prompt routing, diagnostics), and token output (compact search, bounded extract/read defaults, truncation or omitted-section reporting). Tune query expansions plus corpus-derived stopwords/downweights when broad terms over-select results.

## Model-facing integration

The package registers the `wiki-tools` skill plus four model tools:

- `list_wiki_templates` discovers template directories from `WIKI_TEMPLATES_DIR`, `<cwd>/templates`, the bundled `templates/` directory, and the monorepo sibling templates directory.
- `create_wiki` creates `pi-extension-<topic>-wiki-local` packages and accepts `docFormat`, `searchStopWordsCode`, and `termWeightsCode` for corpus-specific tuning.
- `update_wiki` previews or applies template refreshes and defaults to dry-run.
- `validate_wiki` checks required package files, Pi metadata, bundled skill files, and unreplaced placeholders.

The command parser also accepts `--query-expansions-code`, `--search-stop-words-code`, and `--term-weights-code`, corresponding to the tool keys `queryExpansionsCode`, `searchStopWordsCode`, and `termWeightsCode`. These are TypeScript fragments embedded in the generated configuration. They are trusted integrator inputs, not sandboxed data. `--apply` sets `dryRun: false`; `--dry-run` sets it true. `--agent-review` and `--no-agent-review` set `agentReview`; `--yes` skips interactive confirmation. JSON commands accept the same camelCase fields. No parser policy changed in the OMP adapter.

Validation checks native extension files and skill metadata when an `omp` manifest is present. Native entries must be nonempty files inside the package after lexical and realpath resolution; directories and escaping symlinks fail. Pi-only generated packages retain their existing checks and result structure.

Generated tool names use the `<extensionId>_wiki_*` convention, including search, extract, and smoke-test tools.

## Additional implementation details

`index.ts` remains the Pi entry and owns the shared four commands/tools. `omp.ts` uses native OMP select/input and the same leading tool execute arguments, adding exclusive native tool scheduling. All utility imports use pure subpaths. The package manifest repeats extensions and skills under `omp`, since OMP does not merge the Pi resource list.

The bundled template exports `localWikiStart` and `registerLocalWikiTools` from its Pi entry. Its additive native entry uses the host-admitted skill catalog, preserves static system-prompt blocks by appending one array entry, and handles missing-docs input before inference while allowing setup/slash/shell dispatch. Search, formats, scoring, tool results, local citations, and the queued review policy are shared unchanged. Template skill and reference files are copied in full.

Generated OMP routing reuses `@firstpick/pi-utils/resource-management` at minimum0.3.3, the existing owner of scoped resource policy. This first-party dependency avoids duplicating selector precedence in generated packages. The native admitted, visible skill is required first; shared profiles apply only with the actual TUI selector. Read settings before branch directives so corrupt settings fail closed even for a pinned branch. Other frontends retain native admission. Topic detection remains independent of skill selection.

The native adapter owns a single pending `wiki-create` AbortController. Session switch, branch, tree, clear and shutdown abort it; input/select receive its signal, and shared creation rechecks cancellation before scaffolding or queuing review. Pi supplies no native lifetime callback. Generated setup optionally reports corpus availability to its OMP adapter, which clears a missing-docs widget only after successful setup with readable pages. Pi's default registration has no callback or extra availability check.

The lockfile records the unpublished utility as the local sibling snapshot. Do not publish this package before `@firstpick/pi-utils@0.3.3` is available. This is local-graph verification, not a fresh npm registry installation.

## Contributor verification

Run checks only with disposable HOME/XDG/agent/workspace/cache paths through the host's resource limiter:

```bash
env -i PATH=/usr/bin:/bin HOME=/private/home TMPDIR=/private/tmp PYTHONDONTWRITEBYTECODE=1 python3 -B tests/verify-isolated.py --out /private/evidence
```

The isolated runner copies source and the sibling utility, reuses an installed Pi dependency tree read-only, and runs `npm test` without installing dependencies. `tests/host-runtime.py` requires an outer `unshare -Urn` and brings up only loopback. It exercises actual fixed Pi/OMP hosts and a scripted provider under a fixed request budget. Use `--host omp|pi --out /private/evidence`, optionally `--archive /private/package.tgz`. It retains failures, request/tool bodies and raw PTY frames. Render retained frames with the repository's pinned xterm.js 6.0.0 headless renderer. Scripted responses prove dispatch and instruction delivery, not model compliance.

Pack outside the checkout with `npm pack --ignore-scripts --pack-destination /private/archive --json`. Compare every archive member against source, including all template, skill and reference bytes. A full native TypeScript check additionally requires the matching upstream dependency graph; missing upstream dependencies must remain an explicit gap.

Contributor fixtures are source-only and excluded from the archive. Run archive tests by copying the source tests into a disposable extracted copy; do not modify the retained tarball. Regression checks cover scoped selection, stale native dialogs, entry containment and local Git setup recovery, including empty checkouts. Fixture host paths may need adjustment on another workstation.

```txt
pi-extension-example-wiki-local/
├── index.ts
├── package.json
├── LICENSE
├── README.md
└── skills/example-local/SKILL.md
```
