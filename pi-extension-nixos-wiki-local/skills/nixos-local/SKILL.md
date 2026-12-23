---
name: nixos-local
description: Answer Nix and NixOS questions from the local official documentation - flakes, the Nix language, nix commands, NixOS modules and options, Home Manager configuration, nixpkgs packaging, overlays, derivations, store and daemon problems. Also for projects that contain a flake.nix or shell.nix.
license: MIT
---

# NixOS/Nix Local Wiki

Use the local official documentation before web sources, and name the Nix or NixOS version an answer applies to. Commands and options are renamed between releases.

## Check the host

Do not assume the user is on NixOS. Look for `nix --version`, `/etc/os-release` and the project's `flake.nix`, `flake.lock`, `shell.nix` or `configuration.nix`. If `nix` is missing, answer from the documentation and project files, mark the result as not evaluated, and do not offer to install Nix. Details: `references/non-nixos-host-policy.md`.

## Choose the source

| Question | Look in |
| --- | --- |
| `nix` commands, Nix language, store, daemon, `nix.conf` | `~/.nixoswiki/nix/doc/manual/source/` |
| NixOS modules, option types, priorities, services | `~/.nixoswiki/nixpkgs/nixos/doc/manual/` |
| Packaging, fetchers, overlays, language frameworks | `~/.nixoswiki/nixpkgs/doc/` |
| Flake concepts, tutorials, dev environments | `~/.nixoswiki/nix.dev/source/` |

With the wiki tools: `nixoswiki_search` (`limit: 5`, snippets off), then `nixoswiki_extract` with an exact heading from `nixoswiki_sections`. Ask for 40 to 80 headings, and for 2 to 5 sections with 4000 to 8000 characters. Use `nixoswiki_related` across linked topics. Without them:

```bash
rg -n 'mkForce' ~/.nixoswiki/nixpkgs/nixos/doc/manual
```

This copy holds only the hand-written manuals. The generated option list and the `nix3-*` command pages are not in it, so a missing result does not mean that an option does not exist. Check the official online option search or the module source for the user's release. Say that your confidence is lower until then. If neither is available, say the option name is unverified. If the copy is missing, name `/nixoswiki-local-setup` and use the online manuals. After an update, run `/nixoswiki-smoke-test`.

An extract with `truncated: true` or a non-zero `omittedSectionCount` is partial, so say so when it lowers your confidence.

## Traps

- A flake in a Git repository sees only tracked files. A new file fails with "does not exist" until it is added with `git add`; it does not need a commit.
- `nix flake metadata` and `nix eval` can write `flake.lock`. Add `--no-write-lock-file` when only looking. `nixpkgs#...` references also download, so prefer the project's own locked inputs.
- Use `nix flake check --no-build` to test evaluation. It proves that the configuration evaluates, not that it builds or that a service starts.
- Never invent a source hash. Use `lib.fakeHash`, build, and copy the hash that Nix reports.
- For conflicting definitions, find both before reaching for `lib.mkForce`, which discards the other value and also its later changes.

Ask before switching a system or home generation, updating a lock file, changing a profile, daemon settings or trusted keys, collecting garbage, or starting a long build. The complete list is in `references/safety-rules.md`.

## Answer

Give the expression or the cause first, then what was evaluated or built and what was not, then the source:

```txt
Source: ~/.nixoswiki/nixpkgs/nixos/doc/manual/development/option-def.section.md - Setting Priorities
```
