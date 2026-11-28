# Development guide: Local NixOS and Nix documentation

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Pi 1.2 start events

Prompt-based routing skips `before_agent_start` events with `messageType: "custom"`. A loaded NixOS skill must not trigger setup warnings or abort an unrelated custom-message continuation. User events and legacy events without `messageType` retain normal routing. The repository's `tests/pi-wiki-start-compat.test.mjs` covers this boundary for all five local-wiki extensions.

## Mock tests

These tests use local fixture docs and do not require NixOS:

```bash
cd pi-extension-nixos-wiki-local
bun tests/mocktest.ts
```

## OMP adapter

`omp.ts` injects native skill admission into the shared registration in `index.ts`. It uses OMP's `getActiveSkills()` and applies shared scoped selection only when the native TUI has the `firstpick-skills` extension command. It does not rediscover excluded skills. The before-start hook preserves each OMP static prompt block byte-for-byte and appends one policy block. Pi keeps its string contract and loaded-skill options. Pi custom continuations return before reading the user prompt. OMP 19.2.1 does not emit this hook for custom continuations and reuses the previous prompt without appending policy.

The six tool parameter schemas and JSON results, search/parser configuration, repository URLs, sparse patterns, five-minute Git timeouts and storage paths are shared unchanged. Native setup uses supported string-array `setWidget` updates and notifications. Missing-docs abort clears native toasts and discards staged messages, so OMP also keeps a warning widget until successful setup or lookup. Modes without UI, including print and JSON, write the same warning to stderr instead. The native boundary tests cover both non-UI modes and preservation of TUI/RPC widget behavior. Native revive events skip routing. Markdown parsing uses frontmatter titles, ignores fenced headings and removes common heading anchor suffixes.

## Isolated verification

Run checks through the host's `t3-build` launcher with an allowlisted environment and disposable NVMe HOME, XDG, agent, corpus, cache and TMPDIR. Never use live credentials or real upstream clones for these checks.

```bash
bun tests/prompttest.ts
bun tests/setuptest.ts
python3 -B tests/host-runtime.py --out /private/evidence/source
python3 -B tests/host-runtime.py --out /private/evidence/archive --archive
python3 -B tests/host-runtime.py --out /private/evidence/pi --host pi
```

The host suite requires existing local Pi dependencies, OMP 19.2.1, Bun, npm and a loopback-only network namespace. It creates synthetic Nix/NixOS documents and local Git remotes, links the actual package, scripts a loopback provider to call all six tools, and saves request/results, prompt parity checks, setup/status/smoke dispatch and genuine PTY frames. It checks passage bytes, sections, links, source names, missing pages, bounds and refresh after an edit. The setup boundary test injects Git timeout results and asserts exact clone/pull arguments and the five-minute deadline, while the host suite runs real local Git commands. It never waits five minutes to force a real Git timeout. Use `--no-skills`, `--ignored`, `--selector` or `--missing` for admission and refusal states. These fixtures establish delivery and behavior, not live inference compliance, real upstream installation, Windows or macOS support.

Inspect final archives outside the checkout. Both entries, all three guides, skill bodies, references and fixture suites must be present. Local pi-utils 0.3.3 is required and unpublished; dependent publication must wait. Fresh registry installation is unverified.

Run the host suite from a repository checkout with sibling `pi-utils` and optional `pi-extension-setup-skills` directories and existing repository dependencies. It resolves those dependencies relative to the package and finds the selected Pi/OMP executable on `PATH`; it does not use a maintainer-specific home directory. `npm run test:native` checks non-UI warnings and the TUI/RPC display contract without launching a host.
