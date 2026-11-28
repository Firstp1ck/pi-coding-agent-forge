# Development guide: ArchWiki Local for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Pi 1.2 start events

Prompt-based routing skips `before_agent_start` events with `messageType: "custom"`. A loaded Arch skill must not trigger setup warnings or abort an unrelated custom-message continuation. User events and legacy events without `messageType` retain normal routing. The repository's `tests/pi-wiki-start-compat.test.mjs` covers this boundary for all five local-wiki extensions.

## Local development note

The global extension symlink loads only the extension file. To load the packaged skill without a standalone `~/.pi/agent/skills/arch-linux-local` copy, install the package as a local Pi package or add it to Pi package settings.

## Preserved package internals

The first tool call builds the cache through the shared `pi-utils` local-wiki engine. Cache invalidation uses schema version, page count, docs path, and newest source mtime.

## Host entries

`index.ts` retains the Pi entry and owns tool schemas, query expansion, setup and the shared routing policy. `omp.ts` registers those same tools and commands through OMP. Its native hook appends a separate system-prompt block, preserving every original block byte and boundary. Pi continues appending to its string prompt. The shared registration type describes only the command notification and tool contracts used here, since the hosts have different full context types. Native revival events and custom-message continuations do not route. OMP discards the returned warning when `ctx.abort()` runs during preparation, so its input hook refuses human input earlier when the corpus is missing. It emits a displayed custom message without triggering a turn. The preparation hook also writes the warning to stderr in non-UI modes, where the host does not emit the interactive input event. Extension-sourced input retains its existing continuation path.

OMP skill admission comes from `getActiveSkills()`, excluding hidden skills. When `firstpick-skills` is registered in TUI mode, the adapter reads the existing resource defaults before applying a branch directive through `pi-utils/resource-management`. An unreadable profile disables the skill trigger even when the branch pins it on, matching the selector. It does not rediscover excluded skills; independent topic detection still applies.

The input hook leaves slash commands, shell escapes and native Python input to the host, so missing docs cannot block setup or exit. Extension-submitted topic starts bypass that early hook. Their preparation refusal also sets a persistent warning widget because native abort drops staged messages and transient notices. A later routed start with available docs clears the widget. Native adapter tests isolate system corpus and package-manager boundaries with a test double; installed-host checks still use real dispatch with private mounted docs and executable doubles.

## Contributor checks and packaging

Run commands through the host build launcher where available:

```bash
t3-build npm test
t3-build npm run docs:generate
t3-build npm pack --dry-run
```

Run from this package directory with `@firstpick/pi-utils` 0.3.3 and TypeBox available. `prepack` regenerates the query-expansion reference. It must remain byte-equal when query policy is unchanged. The archive includes both host entries, all three guides, the complete skill and references, its generator, and the focused routing tests.

The repository regression `tests/pi-wiki-start-compat.test.mjs` covers Pi custom-message starts. Native acceptance additionally requires actual provider-dispatched calls for all six tools, bounded excerpts, nonexistent pages, cache refresh and prompt-block preservation. Use a private user and mount namespace with private propagation to bind synthetic HTML over `/usr/share/doc`. Never edit the system corpus or add a product setting just for tests. Use a private network namespace with loopback only for scripted provider requests. Setup tests use private PATH package-manager doubles, never real sudo or pacman.

The current shared utility version 0.3.3 is unpublished. Verify its required exports locally and publish it before publishing this consumer. Local source and archive checks do not establish registry installation.
