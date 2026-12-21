# Generalized Wiki Skill Quality Improvements

This note summarizes what should be generalized from the Raspberry Pi wiki evaluation into future Pi local wiki package creation.

## Generalizable lessons

### 1. Profile the corpus before tuning

Record these facts for every new wiki:

- canonical local docs path
- upstream repo/source URL and expected setup behavior
- source format: `markdown`, `asciidoc`, or `html`
- file extensions to index
- whether docs use includes/partials/generated pages
- whether source files or rendered output are more faithful
- known broad terms that should be downweighted in searches
- domain-specific synonyms and query expansions

Why: Raspberry Pi docs are AsciiDoc-heavy and include many partial files. A Markdown-biased parser produced inaccurate titles/headings until format-specific parsing was enabled.

### 2. Validate title and heading fidelity

Do not rely on package validation alone. Inspect 5-10 pages and verify:

- page title matches the human-visible document title
- section list matches source headings
- code comments and delimited blocks are not treated as headings
- include-only parent pages contain useful expanded text or are intentionally excluded
- local links resolve to useful related pages

### 3. Prefer exact-section extraction after search

Recommended answer workflow for most local wikis:

```txt
search -> sections -> exact section extract -> final answer with citation
```

Use query extraction for exploration, but switch to exact section extraction when headings are known. Query extraction can over-select sections when broad domain terms appear in many sections.

### 4. Build domain-specific search tuning

For each wiki, add:

- query expansions for common aliases and renamed tools
- broad-term downweights or stopwords where supported
- examples of good search queries in the skill
- page/section hints for high-frequency support scenarios

Illustrative examples from the Raspberry Pi evaluation, not reusable defaults:

- `ssh` -> remote access, headless, raspi-config
- `camera` -> rpicam, libcamera, Picamera2, camera_auto_detect
- `config` -> config.txt, dtoverlay, dtparam
- `pico` -> RP2040, RP2350, Pico SDK, MicroPython

For each new wiki, derive aliases, stopwords, and downweights from that wiki's corpus and realistic simulations instead of copying these examples.

### 5. Bound token output by default

Defaults should optimize for useful evidence, not maximum recall:

- search: `limit: 5-10`, snippets only when useful
- sections: cap default headings and report `omittedSectionCount`
- extract: cap sections and chars, report omitted/truncated state
- read: reserve for broad context only

A good target is:

- search output under ~4 KB for routine `limit: 5`
- focused extract under ~6 KB for final-answer evidence
- explicit warning when omitted/truncated output affects the answer

### 6. Run multi-difficulty simulations

Before finalizing, create at least five realistic prompts:

1. novice setup question
2. beginner configuration question
3. intermediate troubleshooting/API question
4. advanced system/architecture question
5. expert edge case or developer workflow

For each simulation, record:

- search query and top 5 results
- selected page and why
- sections output size and omitted count
- extract output size, matched sections, omitted/truncated state
- whether the expected page was found, at which rank, and whether the section answers the question

Report hits and misses as counts. Keep the questions so they can be run again after a corpus update.

## Skill/tooling improvements to consider next

These are reusable improvements for future local wiki packages.

Implemented in the generalized template:

- `minTokenMatches` and `requireAllTerms` for query extraction.
- Corpus-specific stopwords/downweights for broad terms via `CONFIG.searchStopwords` and `CONFIG.termWeights`.
- Compact search output that returns title/path/score by default and snippets/details on request.
- A generated `references/evaluation.md` scaffold for standard Markdown evaluation reports.
- Link-resolution and parser smoke tests via the generated smoke-test command/tool.
- Parser-specific AsciiDoc smoke handling for code comments and delimited blocks.

Still useful future improvements:

- Add an interactive simulation/evaluation helper command that runs standard prompt simulations end-to-end.
- Expand link-resolution tests for anchors, generated-page structures, and corpus-specific include conventions.
- Add dedicated parser fixture tests for Markdown, AsciiDoc, and HTML templates.

## Recommended generated-package artifacts

Each mature generated wiki package should include:

- `references/evaluation.md` — corpus profile and initial audit
- `references/simulation-evaluation-YYYY-MM-DD.md` — realistic prompt simulations
- tuned `skills/<skill>/SKILL.md` with precise workflow and known page/section hints
- README notes about corpus format, setup behavior, and limitations
