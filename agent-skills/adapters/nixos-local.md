Answer Nix and NixOS questions from the official manuals for the target version, online first with an offline fallback - flakes, the Nix language, nix commands, NixOS modules and options, Home Manager configuration, nixpkgs packaging, overlays, derivations, store and daemon problems. Also for projects that contain a flake.nix or shell.nix.

Name the Nix or NixOS version an answer applies to. Commands and options are renamed between releases.

## Target and sources

Do not assume the user is on NixOS. Look for `nix --version`, `/etc/os-release` and the project's `flake.nix`, `flake.lock`, `shell.nix` or `configuration.nix`. If `nix` is missing, answer from the documentation and project files, mark the result as not evaluated, and do not offer to install Nix. See the [policy for other hosts](references/non-nixos-host-policy.md).

| Question | Official source |
| --- | --- |
| `nix` commands, Nix language, store, daemon, `nix.conf` | Nix manual for the release, `nix.dev/manual/nix/` |
| NixOS modules, option types, priorities, services | NixOS manual for the release, `nixos.org/manual/nixos/` |
| One option's type and default | `search.nixos.org/options` for the release channel, or the module source |
| Packaging, fetchers, overlays, language frameworks | Nixpkgs manual for the release, `nixos.org/manual/nixpkgs/` |
| Flake concepts, tutorials, dev environments | `nix.dev` |

Home Manager has its own manual at `nix-community.github.io/home-manager/`. The NixOS and Nixpkgs manuals are very large pages. For a direct fetch, use the manual source of the release branch, for example below `raw.githubusercontent.com/NixOS/nixpkgs/nixos-26.05/nixos/doc/manual/`.

---

The local copy is in `NIXOSWIKI_DOCS_PATH` or `~/.nixoswiki/`. The [source map](references/source-map.md) shows which folder covers which question, and the [query expansions](references/query-expansions.md) list more search terms. It holds only the hand-written manuals from the development branches. The generated option list, the `nix3-*` command pages and the Home Manager manual are not in it. A missing result does not mean that an option does not exist. If the official option search is also unavailable, say that the option name is unverified.

If you cannot run the helper, search `*.md` and `*.rst` in that directory with the host's file search for one literal term. Do not follow links out of it. Open at most five pages.

---

## Safety

Ask before you switch a system or home generation, update a lock file, change a profile, daemon settings or trusted keys, collect garbage or start a long build. The full list is in the [safety rules](references/safety-rules.md) and the [troubleshooting policy](references/troubleshooting-policy.md).

- A flake in a Git repository sees only tracked files. A new file fails with "does not exist" until `git add`. It does not need a commit.
- `nix flake metadata`, `nix flake check`, `nix eval` and `nix path-info` can write `flake.lock`. Add `--no-write-lock-file` when you only look. `nixpkgs#...` references also download, so prefer the project's locked inputs.
- `nix flake check --no-build --no-write-lock-file` tests evaluation. It does not prove that the configuration builds or that a service starts.
- Never invent a source hash. Use `lib.fakeHash`, build, and copy the hash that Nix reports.
- For conflicting definitions, find both before you use `lib.mkForce`, which discards the other value and its later changes.
