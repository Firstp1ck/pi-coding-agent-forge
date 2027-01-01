# Firstpick Agent Skills reference

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## Scope and requirements

The project needs npm and Node.js 22.20 or newer for the examples. Use a trusted project with a package.json. The bundle has no runtime npm dependencies. The separate [skills CLI](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-sync) handles project installation.

- The npm install command adds the bundle and CLI to this project. It enables no skills. The `--include` filter selects what to sync. The `-a` flag selects where to link it.
- Codex, Antigravity, Cursor and OpenCode share `.agents/skills/`. With the default symlink mode, even `skills sync -a claude-code` alone links the selected skill in both `.agents/skills/` and `.claude/skills/`. Any agent that reads the shared folder, including Pi, may discover the skill.
- Project links point into node_modules. Keep dependencies installed. For a checkout that cannot use symlinks to node_modules, add `--copy` to sync and verify your host's directory. A shared directory may still have agent-specific links.
- The standalone Pi and OMP installation paths are unchanged. Avoid selecting the same workflow here and in an existing installation. Some hosts display duplicate names.
- Host support for explicit invocation varies. A manual skill's instructions and metadata guide selection. They cannot enforce permissions. Use the host's access controls.

In Linux checks, Codex CLI and Claude Code listed all 123 skills in the initial bundle. Antigravity CLI listed all 123 skills from the published package through dedicated links in `.agent/skills/`. In separate checks, it found `frontend-design` through the dedicated folder and through the shared `.agents/skills/` folder. The installer populated the shared folder for Cursor and OpenCode, but discovery in those clients remains unverified. These checks did not run any workflows.

## User installation

Run the [Forge installer](https://paf.firstpick.dev/#bundle-install-heading) from any directory with `curl`, a POSIX shell, Node.js and npm. It installs the bundle and CLI in `${XDG_DATA_HOME:-$HOME/.local/share}/firstpick-agent-skills`.

List the review skills from this installation.

```sh
"${XDG_DATA_HOME:-$HOME/.local/share}/firstpick-agent-skills/node_modules/.bin/firstpick-skills" review
```

To use a skill in a project, review it in `node_modules/@firstpick/agent-skills/dist/skills/` under the installation directory. Copy the full skill folder to the [project folder your agent reads](#agent-specific-links), then restart the agent. For links managed through your project's npm dependencies, use the [project-local install](README.md#install).

## Agent-specific links

The [single-agent commands](README.md#link-in-one-agents-folder) link one workflow directly from this project’s `node_modules/@firstpick/agent-skills/dist/skills/`. Run them from the project root. They stop if the local skill is missing or either destination directory is a symbolic link. If a workspace installed the dependency in a parent directory, use the ZIP instead. These commands need a POSIX shell and symbolic link support.

| Agent | Project folder | Compatibility |
| --- | --- | --- |
| Codex CLI | `.codex/skills/` | Codex CLI found the skill in a trusted Git repository. Other clients may require the [documented shared location](https://developers.openai.com/codex/skills/). |
| Claude Code | `.claude/skills/` | [Claude Code project skills](https://code.claude.com/docs/en/skills) use this folder. |
| Antigravity | `.agent/skills/` | [Antigravity](https://antigravity.google/docs/skills/) supports this older spelling for compatibility. Antigravity CLI also reads `.agents/skills/`. |
| GitHub Copilot | `.github/skills/` | [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) also checks `.agents/skills/` and `.claude/skills/`. |
| Cursor | `.cursor/skills/` | The [Grok Build Agents Window](https://docs.grok.com/build/agents-window/skills) (formerly Cursor) also reads `.agents/skills/`. |
| OpenCode | `.opencode/skills/` | [OpenCode](https://opencode.ai/docs/skills/) also checks the shared and Claude folders in parent directories. |
| Cline | `.cline/skills/` | [Cline](https://docs.cline.bot/customization/skills) can find the shared setup through `.claude/skills/`. |
| Kiro CLI | `.kiro/skills/` | Use a trusted workspace. Keep the dedicated link if your [Kiro CLI](https://kiro.dev/docs/cli/skills/) does not read `.agents/skills/`. |
| Qwen Code | `.qwen/skills/` | [Qwen Code](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/) prefers this folder over `.agents/skills/` for duplicate names. |
| Grok Build CLI | `.grok/skills/` | The [terminal client](https://docs.grok.com/build/agents-window/skills) needs this project link even when you use shared sync. |

These commands leave the shared folder untouched. An existing shared copy stays visible. Folder selection cannot restrict which tools may read the files. Use a separate checkout if you need to isolate a workflow.

Direct links follow the installed package as you update it. The skills CLI does not track them. If a link already exists, inspect its destination before changing anything. To undo a direct link, remove only the symbolic link you created. Keep the target folder and any unrelated skills intact.

## Manual installation

Choose a [Forge release](https://github.com/Firstp1ck/pi-coding-agent-forge/releases) with a skills ZIP. Download both the ZIP and the matching `.zip.sha256` file. The source archives contain the entire repository. On Linux, run `sha256sum -c firstpick-agent-skills-VERSION.zip.sha256` in the download directory, replacing `VERSION` with the listed version. On macOS, use `shasum -a 256 -c` with the same file. Stop if the check fails.

Extract the ZIP outside your project. Inspect `skills/architecture-review/SKILL.md` and any scripts, then copy the entire `architecture-review` folder into the [folder for your agent](#agent-specific-links). Check that it is a real directory and that you will not overwrite an existing skill. For shared setup, copy it to `.agents/skills/` and `.claude/skills/`. Add a separate copy to `.grok/skills/` for Grok Build CLI. Keep the license and helpers. Restart the agent and ask for an architecture review. The npm commands below apply only to managed installations.

Manual copies receive no automatic updates. Back up local edits and replace the whole folder to update or roll back. Remove only your copy to uninstall. Avoid enabling the same skill twice. The download can be installed offline, but individual workflows may still need network access, tools or credentials.

## Select and inspect

The installed package includes `dist/catalog.json` if you want to trace a workflow back to its original package. Each release contains a snapshot. Edits in a Pi or OMP checkout do not update your installed npm dependency.

Run `npx --offline firstpick-skills` for all names and descriptions. An optional name fragment filters the list. `--show <name>` prints the complete instructions. Inspect any helper scripts in the installed dependency before running them.

For a dry run with two skills, use the following command. Remove `--dry-run` and add `-y` to apply the selection. You can replace the agent names with others from the [CLI agent list](https://github.com/vercel-labs/skills/blob/main/docs/agents.md).

```sh
npx --offline skills sync -a codex claude-code antigravity --no-remote --no-cleanup --include '@firstpick/agent-skills#fix' '@firstpick/agent-skills#writer-novel' --dry-run
```

The filter matches the npm name and optionally one skill after `#`. Using just `@firstpick/agent-skills` selects the whole bundle. Quote filters to protect them from shell expansion. The CLI records project selections in skills-lock.json. Keep the npm lockfile and the exact selection command for repeatable setup. An unrestricted future sync can expand that selection. No automatic sync is needed.

`--no-remote` excludes Git skill sources. `--no-cleanup` leaves previously installed skills in place. `--offline` tells npm to use the local CLI. These flags do not limit a workflow's network access once invoked.

## What carries over

- Use the maintained names for merged skills and the short names for former prompt aliases. For example, use `review`, `pr`, `summary` and `performance-boost`. The Rust skill is `rewrite-in-rust`.
- The writer skills use ordinary project files. Select `writer-workflow` and any specialties you want. The guided Pi menu and project manager stay in Pi.
- The five documentation skills check the official documentation online first and can fall back to a local copy. See [Documentation lookup](#documentation-lookup).
- `repo-explorer`, `skill-evaluator` and archive maintenance need Python 3.10+. Use a dedicated private archive for `LEARNINGS_DIR`. Refreshing it copies Markdown notes and rebuilds indexes. Memory skills ask for a separate private root containing MEMORY.md and memory/. T3 registry commands require an explicit private `--env-file` path.
- `brave-search` sends queries to Brave using an existing `BRAVE_SEARCH_API_KEY`. It can incur charges. Model comparisons, web research, GUI checks and media generation require the corresponding tools and permissions. Do not assume a provider, browser or sandbox is available.
- Git review, release planning, questionnaires, interviews and checklist execution use the host's conversation and tools. They do not provide automatic enforcement, unattended continuation or Pi dialogs. Native DOCX and workbook editors require their original validation and commit tools. The bundle excludes both.
- Provider authentication, model controls, tool restrictions, rollback history, session interfaces, voice, themes and Web UIs require host-specific integrations. Keep those in their supported hosts.

## Documentation lookup

Once installed, `arch-linux-local`, `hyprland-local`, `nixos-local`, `raspberrypi-local` and `quickshell-local` can activate automatically when your question matches their topic. You can also ask for one by name. They look for the version you use, search the official documentation with your agent's web tools, and cite the page and heading. They use `curl` 8.4.0 or newer only for a known official HTTPS address that the page reader cannot open, and discard the file unless the whole page arrived. If the web is unavailable or does not cover your version, they search a local copy. Ask for an offline lookup to skip the web.

Web searches send your question's terms to your agent's search provider. The skills tell the agent to leave private logs, host names and configuration out of them, but cannot enforce it. Local lookups use no network.

You provide the local copy. The skills never install, download or update one.

| `--topic` | Default location | Change it with | What is missing |
| --- | --- | --- | --- |
| `arch` | `/usr/share/doc/arch-wiki/html/en/` from the `arch-wiki-docs` package | `--root` | Other languages and other distributions' documentation |
| `hyprland` | `~/.hyprwiki/content/` | `--root` | Pages for older releases |
| `nixos` | `~/.nixoswiki/` | `--root` or `NIXOSWIKI_DOCS_PATH` | Generated option lists, `nix3` command pages and Home Manager |
| `raspberrypi` | `~/.raspberrypiwiki/documentation/asciidoc/` | `--root` | Datasheets, SDK reference pages and images |
| `quickshell` | `~/.quickshell-docs.offline/` | `--root` or `QUICKSHELL_DOCS_PATH`, without `.offline` | Most Qt modules other than QML, Quick, Controls and Layouts |

Each skill folder contains a lookup helper that also works on its own. It needs Python 3.10 or newer. All topics except Quickshell also need ripgrep (`rg`). Run it from a copied or linked skill folder.

```sh
python3 scripts/local-docs.py --topic hyprland 'Static effects'
```

- The search is for one literal term of 2 to 200 characters, without regard to case. It is not a question or pattern search. In HTML pages, a phrase that is split by formatting or a line break can be missed.
- `--limit` returns 1 to 10 pages (default 5). `--timeout` sets the time limit in seconds, up to 30 (default 10).
- The result is at most 16 KiB. It names the pages, headings and lines, and says when more pages matched. It reads at most 40 matching files. If others were not read, the result is marked incomplete, also when nothing was found. Pages above 2 MiB and links inside the documentation are refused.
- "No match" is a completed lookup. A missing copy, a missing program, a timeout or a failed check is reported as an error.
- On Linux, the helper refuses a link even if it replaces a folder during the lookup. On macOS this also needs permission to list each folder. Windows cannot hold folders open this way, so use only a copy that nothing else is changing. The result says when this applies. After the lookup, your agent opens the named page itself, outside these checks.
- For Hyprland, NixOS and Raspberry Pi, the result shows the commit of a Git checkout. It does not detect local edits.

For Quickshell, the helper checks the whole snapshot before it answers, and one changed page stops the lookup. Create the snapshot again with the tool that made it. A guide-only checkout is not used, because its version cannot be verified. `--kind` limits the search to `quickshell-api`, `quickshell-guide` or `qt`. `--docs-version v0.3.1`, or `QUICKSHELL_DOCS_VERSION`, refuses a snapshot of another Quickshell version. The result names Qt pages that could not be downloaded when the snapshot was made. The snapshot records no licence, so check the upstream terms before you republish its text.

The helper was tested on Linux. macOS and Windows are untested.

## Updates, removal and troubleshooting

For shared sync, update the dependency to a reviewed archive or registry version. Run the same filtered sync again to refresh links, copies and the lockfile. To roll back, install the previous version and repeat its sync. This does not undo changes made by running a skill.

Before removing a skill, check that the project lock lists this package as its source. A named removal can also target a hand-written skill. To remove only the example from the README, run `npx --offline skills remove architecture-review -a codex claude-code antigravity github-copilot cursor opencode cline kiro-cli qwen-code -y`. Remove the dependency with `npm uninstall -D @firstpick/agent-skills` only after removing the skills you selected from it.

If a skill is missing, check the spelling with `npx --offline firstpick-skills`, confirm the dependency is installed directly in the current project and inspect the dry run for collisions. The CLI skips a directory it does not manage. Preserve custom work and choose one source. Restart the agent in the project after changes. For a remote session, ensure the remote checkout has the same files and dependencies.
