# Development guide: Hyprland Wiki Local

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Pi 1.2 start events

Prompt-based routing skips `before_agent_start` events with `messageType: "custom"`. A loaded Hyprland skill must not trigger setup warnings or abort an unrelated custom-message continuation. User events and legacy events without `messageType` retain normal routing. The repository's `tests/pi-wiki-start-compat.test.mjs` covers this boundary for all five local-wiki extensions.

## Preserved package internals

The first tool call builds the cache through the shared `pi-utils` local-wiki engine. Cache invalidation uses schema version, docs path, page count, and newest source mtime. Markdown parsing uses frontmatter titles and ignores headings inside fenced code blocks.

## Host entries

`index.ts` retains Pi registration and the six shared TypeBox tool contracts. `omp.ts` registers the same tools and commands, and adapts only the start hook. OMP 19.2.1 supplies `systemPrompt: string[]` without Pi's `systemPromptOptions`. The OMP hook uses `getActiveSkills()` and appends guidance as one new block, preserving every existing block byte for byte. It never scans excluded skill directories.

When `firstpick-skills` is registered and the context is TUI, routing also applies shared global/model settings and the last branch directive. An explicit empty selection disables the skill trigger, but topic detection still works. RPC/print use only the native admitted catalog. Custom-message starts return before inspecting the prompt. Both entries use the same routing policy, setup warning, abort request, search tuning, corpus, cache and public results.

OMP discards the returned custom message and transient warning when a start hook aborts before request preparation commits. The native entry therefore also displays the missing-corpus warning in a widget. Setup clears it only after a successful operation leaves a usable Markdown corpus. A later routed start with an available corpus also clears it. Pi keeps its existing warning/message behavior. OMP modes without UI, including print and JSON, write the warning to standard error; missing-corpus starts abort without a provider request.

Native skill-triggered routing ignores `hide: true` metadata, including OMP's normalization of `disable-model-invocation`. An unreadable shared profile disables that trigger without bypassing topic routing. Regression tests cover both boundaries, JSON stderr and a successful Git update of a checkout with no Markdown pages.

The tools are `hyprwiki_search`, `hyprwiki_read`, `hyprwiki_sections`, `hyprwiki_extract`, `hyprwiki_related` and `hyprwiki_smoke_test`. Their schemas and execute implementations are shared. Host parameter transport is exercised with actual tools, not just registration metadata. Commands are `hyprwiki-status`, `hyprwiki-local-setup` and `hyprwiki-smoke-test`; none conflicts with a native slash command in the checked OMP version.

## Checks and fixtures

With this package's dependencies available, run from its directory:

```bash
t3-build npm test
```

The shipped suite includes its corpus generator and explicit test-only OMP module loader. It creates a disposable home under `TMPDIR`, never uses the user's wiki, and verifies Pi strings, OMP block boundaries, admitted skills, shared selector settings, custom-message no-ops and missing-corpus warnings/aborts. Its host double tests the adapter contract; it does not replace installed-host verification.

Runtime acceptance uses installed Pi 1.6.0 and OMP 19.2.1 with isolated HOME/XDG/agent/workspace/cache and disabled implicit providers. A network namespace permits only a scripted loopback provider. The independent synthetic Markdown corpus specifies titles, passages, headings and links. Actual tool calls verify search, read, sections, extract, related, smoke checks, missing pages, bounded results, citations and cache refresh after an edit. Setup uses a private local Git remote and a PATH Git wrapper that redirects only the clone URL, with controlled failure cases. No real documentation repository is cloned or updated.

Source and extracted npm archive checks use local `pi-utils` 0.3.3, including its minimum imported exports. The archive must contain both entries, all three guides, unchanged skill/reference bytes, tests and corpus fixtures. Runtime operations use paths reported by OMP after plugin linking. Captures retain actual PTY bytes rendered with xterm.js 6.0.0 and headless Chromium. These checks establish local Linux behavior and instruction delivery only. They do not establish fresh registry installation, online setup, model compliance or other-platform compatibility.
