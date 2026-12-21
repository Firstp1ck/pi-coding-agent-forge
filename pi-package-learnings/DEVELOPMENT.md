# Development guide: Troubleshooting learnings

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Entries and ownership

`index.ts` retains Pi's custom settings list. `omp.ts` uses OMP's native select/input dialogs and adds exclusive scheduling and essential tool loading. Both register shared storage, setup, and tool behavior through `core.ts`. Native setup keeps a local draft and applies only after the explicit Apply row. Noninteractive setup permits health checks and refuses configuration dialogs.

The package manifests repeat extensions and skills for both hosts because OMP's manifest replaces the Pi resource object. `ret-learnings` and `sum-learnings` replaced the 0.1.x prompt templates and OMP `commands/` copies so that Claude Code, Codex, and Antigravity also receive their arguments. They set `disable-model-invocation: true` and ship `agents/openai.yaml` with `policy.allow_implicit_invocation: false` for Codex. `scripts/check-skills.mjs` runs before tests and packing. It verifies both skills' names, descriptions, invocation policy, and Codex policy file, rejects leftover `$ARGUMENTS`-style placeholders, and requires `pi.skills`/`omp.skills` without prompt or command entries. Pure utility imports use `/paths` and `/text` to avoid loading Pi UI code under OMP. Minimum local utility version is 0.3.3. That version is unpublished, so this package cannot yet claim a fresh registry install.

No prompt or system-prompt hook rewrites host instructions. Host-owned skill loading delivers the unchanged resources. OMP system-prompt arrays remain native. The three skills name the native tools first and `skills/learnings/scripts/learnings.py` as the path for hosts without them.

## Tool contracts

All tools keep their original text content and structured `details`. Schemas use TypeBox. Native scheduling adds no fields to returned results.

| Tool | Inputs | Details |
| --- | --- | --- |
| `learnings_search` | Nonempty `query`, optional `limit` 1–50 | Query, archive directory/source, count, matches with snippets/references, referenced files |
| `learnings_read` | Nonempty `reference`, optional `maxChars` 1000–100000 | Reference, directory/source, selected path, truncation and character counts |
| `learnings_add` | Nonempty title/slug, issue, tried, solution, verification | Directory/source, slug/path, updated flag, summary status/code/stdout/stderr |
| `learnings_sync` | Empty object | Directory/source, status/code/stdout/stderr, summary path and health |

Source markers remain `env`, `symlink`, and `default`. An explicit environment override uses `env`. Add writes the note before summary generation; a helper error remains in the existing summary result shape rather than erasing the saved note. Helpers run with a 20-second timeout and an explicit resolved archive. Setup checks Bash and Python before opening configuration. Missing executables yield a nonzero code and visible diagnostic.

Path checks use lexical containment and the nearest existing ancestor's real path. Candidate reads and note enumeration exclude escaped links. Explicit escaped read paths refuse before title fallback. Dangling links are refused when containment cannot be proven. Helpers validate resolved note/archive/output paths. These are local filesystem checks, without a new locking or hostile-concurrency contract.

Without a configured archive or link, the default is `~/.pi/agent/LEARNINGS`, computed from the home directory like the helper fallback. Setup and `--check` resolve through the same env, link, default order as the tools. When the archive is the stable link path itself, setup creates a real directory there and skips linking, because replacing that path with a link would move the new archive aside or delete it and leave a self-referencing link. `tests/default-archive.test.mjs` runs with a scratch HOME and covers the unconfigured check, a cancelled setup, the applied default and a link without an environment file. `scripts/check-skills.mjs` also rejects the maintainer's disk layout, name, dotfiles path and home directory in every shipped file except the license; its pattern list is in that script.

Native setup trims path input before expanding `~/`, keeping the draft, applied directory and environment-file reader consistent. A bare `.md` reference is an explicit path: an escaping symlink must fail before title lookup, even when another note mentions that filename. Regression tests cover both boundaries alongside ordinary title lookup.

## Search and add script

`skills/learnings/scripts/learnings.py` searches the source notes, not the summary, so a missing refresh cannot hide a note. Words match at word starts, rare words weigh more, and title matches weigh more. `add` reads the note from stdin, because shell arguments break on backticks and quotes. It creates the file exclusively and never overwrites one. The index is rebuilt with `scripts/learnings-summary` of this package, or with an installed wrapper when only the skill directory was copied. Links that leave the archive are skipped. The script reads `learnings.env` without executing it.

## Generated formats

`sync-learnings.py` sorts root Markdown notes, excluding README, INDEX and summary, and copies each to `archive/<stem>-<first12-sha256>.md`. It retains old snapshots. Manifest entries contain title, source, archive, full SHA-256, byte size and UTC mtime, with root and generation time at the top level. `INDEX.md` preserves original source references.

`summarize-learnings.py` builds the routing summary from the manifest and up to six nonempty, non-heading archive lines. Generated timestamps remain part of the existing format. Deterministic fixture checks freeze time without changing product output. Model-generated prose is not the helper's index oracle.

Bash wrappers resolve their real file path so OMP-linked resource paths work. An explicit `LEARNINGS_DIR` takes precedence over sourced configuration, matching extension tool resolution. `LEARNINGS_ENV` selects the shared configuration file. The default storage remains Pi's shared archive; there is no automatic OMP migration.

Setup retains default timer behavior and writes the original systemd unit contracts. Tests must never use a real timer or the default archive. Setup writes an unquoted environment assignment, so supported configuration examples use simple paths. Timer units still use standard Pi paths, and setup does not install global bin wrappers.

## Local checks

Use a disposable dependency graph and private HOME/XDG/agent/workspace/archive paths on NVMe. Run all commands through `t3-build` before the allowlisted environment. Dependencies can link to an existing Pi host tree plus the repository's local pi-utils. Do not install from the registry while utils 0.3.3 is unpublished.

```bash
t3-build npm test
t3-build bash -n scripts/learnings-summary scripts/learnings-sync scripts/run-sync-with-notification.sh
t3-build npm pack --ignore-scripts --json --pack-destination /private/nvme/output
```

The JavaScript tests cover shared tool contracts, private storage overrides, title/slug lookup, empty/missing input, traversal and symlink refusal, native cancellation, exclusive scheduling, missing executables, and lifecycle cancellation before a late Apply response. Session switches, branches, tree navigation, clearing and shutdown cancel the native setup draft. Five Python tests cover the search and add script. Four more check exact independent index/summary/manifest bytes with fixed time, source references, repeat generation, escaped inputs, and wrapper execution through a symlink. Set `LEARNINGS_PACKAGE` to an extracted archive to run these external tests against its shipped files.

`tests/host-runtime.py` exercises actual source or extracted-archive Pi and OMP. It uses a loopback scripted provider, a fixed 26-request budget, per-command and overall timeouts, and owned process-group cleanup. Run inside a private user/network namespace with only loopback enabled. Pass `--host pi|omp`, `--out /private/evidence`, and optionally `--archive /private/package.tgz`. Its host paths identify the tested installation; adjust those for another machine. The fixture never uses them as agent providers.

The runtime checks native command/tool ownership, cancel/apply with `--no-timer`, private directory backup/link replacement, all four dispatched tools, invalid and escaped reads, exact saved note bytes, snapshot hashes and source references, and complete `ret-learnings`/`sum-learnings` skill bodies delivered through `/skill:` with arguments. A private PATH `systemctl` denies and records unexpected calls. A private notification double prevents desktop notifications. OMP's linked skill path is used to invoke helpers. Raw PTY bytes, provider requests/results, actual private storage and command environments are retained. Genuine terminal frames can be rendered with the repository's pinned xterm 6.0.0 renderer and headless Chromium.

Native upstream typechecking requires the matching OMP dependency graph. Missing upstream dependencies must remain an explicit limitation; loading and fixtures are not a full native compiler pass. No Windows/macOS, real scheduling, external inference, or model-compliance claim follows from these checks.
