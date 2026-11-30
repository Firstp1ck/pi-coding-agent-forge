# Technical reference: Local NixOS and Nix documentation

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Local NixOS/Nix documentation retrieval for Pi and OMP.

## Sources

The setup command creates minimal sparse, shallow, blob-filtered checkouts under `~/.nixoswiki`:

- `NixOS/nixpkgs` — `doc/` and `nixos/doc/`
- `NixOS/nix.dev` — `source/`
- `NixOS/nix` — `doc/`

Sparse checkout patterns exclude common images, archives, media, fonts, and binary artifacts to keep the local corpus focused on documentation text.

## Commands

- `/nixoswiki-status` — show docs path, page count, repository revisions, and cache timestamp.
- `/nixoswiki-local-setup` — clone/update the three official documentation sources.
- `/nixoswiki-smoke-test` — run compact parser/search/extract/read checks against representative NixOS/Nix topics.

Set `NIXOSWIKI_DOCS_PATH=/path/to/docs` to override the corpus path, useful for tests.

## Tools

- `nixoswiki_search` — compact output by default, optional snippets, query expansions, and corpus-specific stopword/downweight tuning.
- `nixoswiki_read`
- `nixoswiki_sections` — supports `maxSections` and omitted-count metadata.
- `nixoswiki_extract` — supports `maxSections`, truncation, and omitted-count metadata.
- `nixoswiki_related`
- `nixoswiki_smoke_test`

## Compatibility and storage

Verified hosts are Linux, Pi 1.6.0 and OMP 19.2.1. OMP local linking requires retaining the linked checkout and its dependencies. `omp plugin link /absolute/path/to/pi-extension-nixos-wiki-local` is user-level, including when used from a project. Restart OMP after linking or updating. Pi installation and commands are unchanged.

`NIXOSWIKI_DOCS_PATH` accepts an absolute path or a leading `~`; the default is `~/.nixoswiki`. Search caches remain under `~/.cache/pi/nixos-wiki-local` on both hosts. Cache refresh checks the document count and newest modification time. Use setup to rebuild after edits that preserve both values.

The optional `nixos-local` skill can activate local routing for a session. OMP respects its native admitted skill catalog. When the `firstpick-skills` selector is active in the TUI, its session, model and global selections also apply. RPC and print sessions do not apply that TUI selector. Topic detection still works with the skill disabled. Unrelated requests without the skill receive no extra routing policy. Pi custom continuations skip routing. OMP custom continuations bypass the routing hook and reuse the previous host prompt, including any policy already delivered.

## Safety and troubleshooting

Setup clones shallow sparse checkouts and excludes common binary files. Existing repositories receive `git pull --ff-only`. An existing non-Git path is reported and left in place. Failed setup does not remove partial checkouts; inspect the reported Git error before retrying. Do not place unrelated repositories at the configured paths.

Missing or empty corpora produce a setup warning and abort local Nix-related lookup. OMP print and JSON modes write setup guidance to standard error; JSON output remains separate. Interactive and RPC sessions keep their native warning display. Run the status command to check the path and page count. The smoke command expects representative upstream pages, so a small custom corpus may be searchable while failing smoke checks. Sparse sources omit some generated command and option references. Verify missing or stale details against official online documentation.

Retrieval reads local documentation. If your agent uses a remote model, retrieved excerpts and local citation paths may be sent to that provider. Routing is guidance, not a guarantee of model behavior. The package does not run Nix diagnostics or system mutations automatically.

## Skill references

The packaged `nixos-local` skill includes reference notes matching the ArchWiki-local style:

- `references/troubleshooting-policy.md`
- `references/safety-rules.md`
- `references/query-expansions.md`
- `references/source-map.md`
- `references/non-nixos-host-policy.md`
