# Development guide: Pi Coding Agent Forge

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Extensions, skills, prompts, themes, companion packages, and developer tools for the [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent).

This public JavaScript/TypeScript monorepo contains Firstpick's Pi ecosystem packages, published through npm with npm and/or Bun. It includes **Pi extensions, Agent Skills, prompt collections, theme bundles, WebUI packages, and companion utilities**.

## OMP port verification

The [OMP verification tooling guide](dev/omp/README.md) explains how to check the shared utilities on OMP. The [compatibility report](omp.md) lists the status of every package. A worker handoff is not acceptance.

Verify the package through its actual OMP link and a final unpacked archive, including meaningful tool or command behavior and Pi regression. Keep source, archive, provider/tool records and genuine terminal captures tied to the same package tree.

## Local app patch maintenance

The Native Tasks for Pi in T3 package uses `patches/t3-pi-native-todo/` as a development mirror. The repository ignores `patches/`, so that mirror is not included in a fresh checkout and must not be a README link target.

Keep the complete delivered package in the target app's verified configuration directory, outside live userdata. See the [PATCH.md storage reference](pi-skill-patch-md/TECHNICAL.md#where-app-patches-are-saved) for user-facing storage and update guidance.

## Skill authoring standards

- Follow the packaged portability guide in [`pi-package-skill-lifecycle/vendor/pi-skill-skill-creator/skills/skill-creator/references/SKILL-PORTABILITY.md`](pi-package-skill-lifecycle/vendor/pi-skill-skill-creator/skills/skill-creator/references/SKILL-PORTABILITY.md) when creating or updating reusable skills.
- Keep portable skill workflows harness-neutral; isolate Pi-only tools, slash commands, and local settings under a `## Pi adapter` section.
- Keep personal runtime memory outside package directories, e.g. `~/.pi/agent/memory/skills/<skill-name>.md` for Pi-local observations.

## Skill packages

These package active Pi skills that are not already bundled in an existing `pi-extension-*` package. Each package uses `pi.skills: ["./skills"]` and includes its full skill directory, including bundled scripts/references/assets.

Extension-bundled skills kept as direct Pi config includes instead of duplicate packages:

- `arch-linux-local` from `pi-extension-archwiki-local`
- `hyprland-local` from `pi-extension-hyprland-wiki-local`
- `nixos-local` from `pi-extension-nixos-wiki-local`

- `@firstpick/pi-skill-acceptance-tester` (`pi-skill-acceptance-tester`) — Use automatically as the final gate before release, handoff, or claiming completion for substantial changes. Runs acceptance/readiness checks, determines pass/fail, and gives a go/no-go recommendation.
- `@firstpick/pi-skill-architecture-review` (`pi-skill-architecture-review`) — Design a new system or subsystem from requirements, review proposed designs and existing code, and choose patterns or interfaces. Covers architecture styles, stack decisions, ownership, dependencies, failure behavior and verification. Absorbed `design-patterns` in 0.1.8.
- `@firstpick/pi-skill-backup-manager` (`pi-skill-backup-manager`) — Use automatically for backup health checks, restore testing, NAS/Gitea backup integrity, 3-2-1 strategy review, backup script audits, or verifying repositories and archives can be restored safely.
- `@firstpick/pi-skill-bug-reporter` (`pi-skill-bug-reporter`) — Use automatically when defects, regressions, failed tests, unexpected behavior, or spec mismatches are found. Produces structured reproducible bug reports with severity, evidence, environment, and actionable next steps.
- `@firstpick/pi-skill-code-quality` (`pi-skill-code-quality`) — Use automatically for code reviews, linting/formatting setup, maintainability checks, complexity concerns, warning cleanup, coding standards, or quality gates in Rust, TypeScript, Python, shell, and mixed repos, and to plan or carry out behavior-preserving refactors, duplication removal, and migrations. Absorbed `refactoring-advisor` in 0.2.0.
- `@firstpick/pi-skill-code-security` (`pi-skill-code-security`) — Use automatically for code security reviews, leaked secret checks, dependency risk, unsafe shell/Python/TypeScript/Rust patterns, auth/input-validation flaws, SAST-style audits, or supply-chain concerns in repositories.
- `@firstpick/pi-skill-competitor-analysis` (`pi-skill-competitor-analysis`) — Use automatically when comparing competing products, services, libraries, tools, vendors, or approaches for market/product positioning, feature matrices, strategic trade-offs, pricing, adoption, or differentiation.
- `@firstpick/pi-skill-deep-research` (`pi-skill-deep-research`) — Infers whether to investigate user experiences across communities, appraise scientific studies or combine methods. Only scientific claims use the classifier and its decision trace.
- `@firstpick/pi-skill-deployment-automation` (`pi-skill-deployment-automation`) — Use automatically for Docker Compose deployments, container updates, stack health checks, rollbacks, compose-file changes, image upgrades, failed deploys, or service restart planning. Provides safe deployment and rollback workflows.
- `@firstpick/pi-skill-design-patterns` (`pi-skill-design-patterns`) — Deprecated: merged into `architecture-review`. Kept for existing installs; not maintained.
- `@firstpick/pi-skill-dolt-database-version-control` (`pi-skill-dolt-database-version-control`) — Use automatically when evaluating or applying Dolt, the Git-like version-controlled SQL database, for database branching, merging, diffs, audit history, rollback, or versioned MySQL replica workflows.
- `@firstpick/pi-skill-feature-development-workflow` (`pi-skill-feature-development-workflow`) — Use for authorized new-capability implementation to classify lightweight versus complex features and govern planning, implementation, integration, review, reporting, and completion gates.
- `@firstpick/pi-skill-network-diagnostics` (`pi-skill-network-diagnostics`) — Use automatically for connectivity, DNS, Pi-hole, port reachability, routing, firewall reachability, TLS/network timeouts, or service access failures. Provides structured network troubleshooting commands and interpretation.
- `@firstpick/pi-skill-paper-summarizer` (`pi-skill-paper-summarizer`) — Use automatically for academic or technical papers, arXiv/PubMed/IEEE/ACM links, PDFs, methodology review, limitations, practical implications, or extracting findings for engineering decisions.
- `@firstpick/pi-skill-performance-boost` (`pi-skill-performance-boost`) — Use automatically for slow code, high CPU/memory, latency, or poor scaling. Profiles first and weighs trade-offs; uses Gemini Neon for multi-x speedups only when the user names the skill or asks for one. Replaces `performance-optimizer` and the code-workflows `performance-boost` skill.
- `@firstpick/pi-skill-performance-optimizer` (`pi-skill-performance-optimizer`) — Deprecated: merged into `performance-boost`. Kept for existing installs; not maintained.
- `@firstpick/pi-skill-refactoring-advisor` (`pi-skill-refactoring-advisor`) — Deprecated: merged into `code-quality`. Kept for existing installs; not maintained.
- `@firstpick/pi-skill-repo-explorer` (`pi-skill-repo-explorer`) — Use automatically before modifying unfamiliar codebases, answering where/how something is implemented, tracing dependencies, mapping repo structure, or planning changes. Explores a repository and returns a strict JSON handoff with key files, symbols, risks, and evidence.
- `@firstpick/pi-skill-research-orchestration` (`pi-skill-research-orchestration`) — Use automatically for engineering investigations, technology selection with 1–5 criteria scoring, and bounded cited lookups with a supported/partial/conflicting/insufficient outcome. Absorbed `tech-deep-dive` and Small Model Reliability's `evidence-first-retrieval` in 0.2.0. Scientific claim classification stays with `deep-research`.
- `@firstpick/pi-skill-sailfishos` (`pi-skill-sailfishos`) — Portable Sailfish OS operations with read-only diagnostic helpers, topic references, and no packaged personal device memory.
- `@firstpick/pi-skill-server-audit` (`pi-skill-server-audit`) — Use automatically for Linux server security reviews, SSH hardening, firewall/open-port audits, user/permission checks, exposed services, or host hardening requests. Produces severity-rated findings and practical remediation steps.
- `@firstpick/pi-skill-spec-vs-impl-checker` (`pi-skill-spec-vs-impl-checker`) — Use automatically when a spec, plan, README, issue, or requirement must be verified against implementation. Traces requirements to code, checks interface contracts, and reports gaps or mismatches.
- `@firstpick/pi-skill-subagent-governance` (`pi-skill-subagent-governance`) — Use only when a parent orchestrator is about to launch, replace, or accept delegated children; covers writer isolation, worker contracts, retry safety, integration acceptance, and reviewer-finding dispositions without duplicating runtime mechanics.
- `@firstpick/pi-skill-tauri-django-react` (`pi-skill-tauri-django-react`) — Use automatically for Tauri + Django + React desktop apps, especially backend lifecycle, CORS/auth, frontend integration, build packaging, dual desktop/web deployment, Rust commands, and platform-specific gotchas.
- `@firstpick/pi-skill-tech-debt-tracker` (`pi-skill-tech-debt-tracker`) — Use automatically when identifying, categorizing, prioritizing, or planning technical debt work, debt sprints, cleanup backlogs, TODO consolidation, or long-term maintainability risks. Tracks debt with severity/effort.
- `@firstpick/pi-skill-tech-deep-dive` (`pi-skill-tech-deep-dive`) — Deprecated: merged into `research-orchestration`. Kept for existing installs; not maintained.
- `@firstpick/pi-skill-test-plan-generator` (`pi-skill-test-plan-generator`) — Use automatically when planning tests from specs, architecture docs, PRs, risky changes, new features, bug fixes, or release work. Generates prioritized unit, integration, E2E, regression, and edge-case coverage.
- `@firstpick/pi-skill-vulnerability-scanner` (`pi-skill-vulnerability-scanner`) — Use automatically when checking CVEs or known vulnerabilities in installed packages, dependencies, Docker images, OS packages, exposed services, or software versions. Produces severity-rated scan reports.

## Packages

### `@firstpick/pi-package-webui`
Pi Web UI companion package for Pi coding agent RPC mode.

- Bundles the `pi-webui` CLI server and `/webui-start` Pi extension command (`/start-webui` alias)
- Starts `pi --mode rpc` and serves a no-build HTTP/SSE web app
- Supports prompt, steer, follow-up, abort, new session, model/thinking controls, slash-command autocomplete, and guided git workflow
- Binds to `127.0.0.1` by default; no authentication, so do not expose it to untrusted networks

### `@firstpick/pi-package-skill-lifecycle`
Bundles the skill lifecycle packages that are designed to work together.

- Includes per-skill memory, skill-bank audit/management, skill evaluation, skill creation, skill refinement-loop resources, and the package-bundled skill lifecycle policy
- Uses Pi package `dependencies` + `bundledDependencies` so npm publication can be self-contained
- Does not include repository-level `tests/routing/`; those fixtures are development/evaluation data

### `@firstpick/pi-prompts-code-workflows`
Adds user-started agent skills for code review, bug fixing, plan implementation, issue analysis, incident triage, and landing-page concepts.

- Skills loaded via `pi.skills: ["./skills"]`; each `skills/<name>/` also carries a Codex `agents/openai.yaml` that disables implicit invocation
- Includes `fix`, `implement`, `review` (deprecated alias `code-review-prompt`), `test-audit`, `edge-case-review`, and more; `npm test` validates every skill and alias
- `performance-boost` moved to `@firstpick/pi-skill-performance-boost` in 0.2.1

### `@firstpick/pi-prompts-git-pr`
Adds user-started agent skills for commits, pull requests, and PR review workflows.

- Skills loaded via `pi.skills: ["./skills"]`
- Includes `check-pr`, `git-staged-msg`, `pr`, `pr-review-branch`, `pr-review-implement`, and `pr-update`, plus deprecated generated `-prompt` aliases
- Detects the repository default branch instead of assuming only `main`

### `@firstpick/pi-prompts-release-docs`
Adds user-started agent skills for release preparation, announcements, and documentation updates.

- Skills loaded via `pi.skills: ["./skills"]`
- Includes `announce-branch`, `announce-version`, `readme-update`, `release-new`, `ship`, `summary` (alias `summary-prompt`), and `update-wiki`
- Writes generated release/announcement artifacts under project-local `dev/` paths

### `@firstpick/pi-prompts-agent-memory`
Adds user-started agent skills for durable agent memory curation.

- Skills loaded via `pi.skills: ["./skills"]`
- Includes `update-memory`, `memory-summarize`, `memory-search-context`, `memory-prune`, `memory-rule-add`, and `memory-session-save`
- Uses standard Pi memory paths under `~/.pi/agent/`

All four packages ship Agent Skills with `disable-model-invocation: true`, so Pi, OMP, Claude Code, Codex, and Antigravity start them only when the user names them. They replaced the earlier prompt templates in 0.2.0.

### `@firstpick/pi-themes-bundle`
Adds Firstpick's custom Pi coding-agent themes.

- Theme bundle loaded via `pi.themes: ["./themes"]`
- Includes Catppuccin, Dracula, Tokyo Night, Gruvbox, Nord, Rosé Pine, One Dark, Solarized, and Everforest themes
- No commands or tools; select themes through `/settings` or `settings.json`

### `@firstpick/pi-extension-archwiki-local`
Adds local ArchWiki retrieval tools to Pi using the installed `arch-wiki-docs` package.

- `/archwiki-status` cache/docs status command
- `archwiki_search`, `archwiki_read`, `archwiki_sections`, `archwiki_extract`, `archwiki_related` tools
- Prefers local ArchWiki evidence for Arch/Linux troubleshooting

### `@firstpick/pi-extension-bang-command-autocomplete`
Adds autocomplete for `!<command>` in Pi.

- Fast suggestions from a built-in command list
- Optional shell-history command indexing via env flag

### `@firstpick/pi-extension-brave-search`
Adds a `brave_search` tool to Pi for up-to-date web search.

- Uses Brave Search API
- Supports query options like country/language/freshness/safesearch
- Includes status/test helper commands

### `@firstpick/pi-extension-cursor-composer`
Adds Cursor SDK Composer 2.5 integration to Pi.

- Registers native Pi provider `cursor-composer/composer-2.5`
- Adds `/cursor-composer-*` setup/status/model commands
- Adds `cursor_composer_agent` tool for explicit delegated Cursor agent runs
- Can append Composer 2.5 to Pi `enabledModels` scoped-model cycling

### `@firstpick/pi-extension-fish-user-bash`
Runs Pi `!` / `!!` commands through fish shell.

- Fish as default shell backend
- Configurable shell path via env var

### `@firstpick/pi-extension-memory-helper`
Adds lightweight daily and per-skill memory commands/tools.

- `/remember` to append notes
- `/memory-search` to search memory files
- `/skill-memory-*` commands and `skill_memory_*` tools for local per-skill memory
- `remember_note` tool for agent use

### `@firstpick/pi-extension-notes`
Adds local notes management inside Pi.

- Create, list, read, update, delete notes
- Fuzzy note lookup and quick status command
- Optional rule-note injection into prompt

### `@firstpick/pi-extension-plan-mode-toggle`
Plan mode workflow controls for Pi.

- `/plan-mode on|off|status`
- `/plan-model [select|provider/model-id]`
- `Ctrl+Q` shortcut for toggle/arm flow

### `@firstpick/pi-extension-git-footer-status`
Enhanced footer/status line for Pi sessions.

- Git status snapshot (branch, dirty state, sync, operations)
- Token/cost/context usage telemetry in footer
- `/git-footer-refresh` command

### `@firstpick/pi-extension-reverse-last`
Undo support for Pi `write`/`edit` file mutations.

- Per-session undo stack
- `/reverse-last [count]` command
- Optional state directory override via env var

### `@firstpick/pi-extension-safety-guard`
Protective confirmation layer for risky operations.

- Confirmation prompts for dangerous bash commands
- Protected-path checks for `write`/`edit`
- Auto-block behavior in non-interactive mode

### `@firstpick/pi-extension-stats`
Usage analytics command for Pi session history.

- Daily token graph (`/stats`, `/stats N`, `/stats all`)
- Input/output/cache breakdown
- Top model usage summary

### `@firstpick/pi-extension-plan-executor`
Autonomous `PLAN.md` checklist execution loop.

- `/execute-plan [path]`
- `/stop-plan`
- `/plan-status`

### `@firstpick/pi-extension-release-npm`
Release orchestration command for this monorepo.

- `/release-npm` runs release checks and optional publish flow

### `@firstpick/pi-extension-release-aur`
Reviewed AUR package setup and release workflow.

- `/release-aur-setup` sets up AUR publishing prerequisites, starting with native Pi-guided SSH key/config/test flow
- `/release-aur` plans, checks, queues agent review, and can create/publish AUR package repos after confirmation
- preflight includes `.SRCINFO`, `makepkg`, `namcap`, optional clean-chroot/repro checks, and conservative git staging

### `@firstpick/pi-extension-todo-progress`
Auto todo/progress tracking extension.

- auto-creates todos for multi-step prompts
- persistent progress widget until completion

### `@firstpick/pi-extension-upgrade-extensions`
Update npm-installed Pi extensions.

- `/extensions-update` with interactive multi-select
- `/extensions-update all` to directly update all available updates

### `@firstpick/pi-extension-wiki-tools`
Scaffold and maintain local wiki/documentation extension packages from templates.

- `/wiki-create`, `/wiki-update`, `/wiki-validate`, and `/wiki-templates` user commands
- `create_wiki`, `update_wiki`, `validate_wiki`, and `list_wiki_templates` agent tools
- bundled `wiki-tools` skill for using `templates/local-wiki-extension`
- safe defaults: create refuses existing targets; update defaults to dry-run

### `@firstpick/pi-extension-anthropic-auth-recovery`
Plan-only recovery assistance for narrowly classified Anthropic compatibility errors.

- selects an authenticated non-Anthropic model only after confirmation
- runs external compatibility-patch status and planning without automatic apply
- supports explicit authenticated RPC/WebUI recovery endpoints and secure local fallback

### `@firstpick/pi-extension-codex-fast-mode`
Session-scoped Fast and Ultrafast modes for subscription-backed Codex requests.

- `/fast-mode` toggle with `on`, `off`, `normal`, `fast`, `ultrafast`, and `status` forms
- applies `service_tier: "priority"` for Fast and `service_tier: "ultrafast"` only for matching GPT-6 Astra requests through `openai-codex` / `openai-codex-responses`
- defaults to Normal, migrates legacy boolean snapshots, persists per session branch, and rejects mutations while busy
- preserves on/off status values and adds `ultrafast` for updated consumers

### `@firstpick/pi-extension-conditional-system-prompts`
Conditionally appends the local Windows policy, optional local-model guidance, and a governance-skill routing bridge.

- loads `APPEND_WINDOWS.md` on Windows
- loads optional `APPEND_LOCAL_MODEL.md` for local providers (`PI_LOCAL_MODEL_PROVIDERS` overrides the set)
- routes turns with the `subagent` tool to the enabled `subagent-governance` skill
- preserves Windows-first ordering and fail-closed missing-skill guidance

### `@firstpick/pi-extension-feature-system-prompt`
Routes feature requests to the enabled `feature-development-workflow` skill.

- classifies requests with the active conversation model in an isolated tool-free session
- distinguishes lightweight and complex features
- injects a short fail-closed skill bridge while preserving bounded continuation context and safe classifier fallbacks

### `@firstpick/pi-extension-loop-guard`
Stops local models that repeat themselves and continues the task from their notes.

- watches streamed reasoning and answer text of local providers (`PI_LOCAL_MODEL_PROVIDERS`, `PI_LOOP_GUARD`)
- aborts a looping reply and starts a new turn with the deduplicated notes, at most three times in a row

### `@firstpick/pi-extension-subagent-minimum-fanout`
Checks reviewer provider/model diversity for Pi subagent tool calls without restricting child fanout.

- allows direct single workers and sequential or parallel workflows
- checks distinct explicit reviewer routes for statically inspectable requests
- leaves workflow scripts and management/recovery actions unrestricted

### `@firstpick/pi-utils`
Shared helpers used by multiple Pi extensions.

- Agent-dir resolution (`PI_CODING_AGENT_DIR` aware)
- Environment boolean parsing
- Agent-relative path resolution
- Subscription limits for the Pi Roam plugins Overview and Usage

## Templates

### `templates/local-wiki-extension`
Reusable scaffold for local documentation/wiki extensions analogous to the ArchWiki and Hyprland Wiki packages.

- local search/read/sections/extract/related tools
- setup/status commands
- packaged skill template for local-docs-first routing
- cache-backed Markdown/HTML corpus indexing

## Utility scripts

- `dev/scripts/install-pi-add.sh` – discovers local `pi-extension-*`, `pi-skill-*`, and `pi-package-*` packages via `dev/scripts/install-pi-add-helper.mjs`, compares installed versions against npm `latest` using npm's in-process `@npmcli/config` + `pacote` registry client with automatic `npm view` fallback, repairs packages present in `node_modules` but missing from Pi user settings, and registers/installs selected or all packages via Pi's batched package manager (falling back to sequential `pi install npm:<package>` on batch failure, wrapper `pi` binaries, or `PI_INSTALL_SEQUENTIAL=1`) with concise per-package results and end-of-run failure diagnostics (supports interactive mode, `--non-interactive`, `--all`, `--dry-run`, `--force`; set `PI_NPM_STATUS_CONCURRENCY` to tune the default concurrency of 24)
- `dev/scripts/pi-tui-perf-diagnose.sh` – runs read-mostly Pi TUI startup, idle-render, extension-isolation, and optional CPU-profile diagnostics with reports written under `/tmp`
- `dev/scripts/check-publish-readiness.sh` – validates package metadata, extension entries, dry-run publish, registry/version status, and local-vs-npm packed contents
- `dev/scripts/package-publishable-changes.sh` – compares ordinary packages through a script-free fast path and compares packages with `prepare`, `prepack`, or `postpack` hooks through their actual temporary tarball; all file lists and contents are compared in one Node process to avoid per-file process overhead on Windows
- `dev/scripts/publish-packages.sh` – plans/applies publish actions dynamically for all package folders or a `--targets-file` shortlist
- `dev/scripts/bump-package-versions.sh` – checks npm published versions first and enforces the next release version for changed packages (`+0.0.1`, rolling `*.9` to next minor `.0`; bumps up or reduces down only when needed); can write publish candidates to a target list
- `dev/scripts/release-workflow.sh` calls the canonical Node coordinator in `pi-extension-release-npm/release/`. Check/plan/publish prepare hooks and bundles only in temporary workspaces. Comparison jobs run concurrently; publication follows selected dependency order. Per-package failures leave independent work running. Root `.release-config.json` excludes unfinished packages, currently `pi-extension-gui-testing`; private packages are skipped. The bundled wrapper uses the same coordinator. See [release implementation contracts and tests](pi-extension-release-npm/DEVELOPMENT.md).
- The default release selection includes `agent-skills`. When checking individual source packages, include `agent-skills` to check the portable archive too. Run `npm --prefix agent-skills run release:plan` for a bundle-only preview. See [catalog generation and adapter review](agent-skills/DEVELOPMENT.md).
- `dev/scripts/sync-pi-package-symlinks.sh` – thin Bash wrapper that runs `dev/scripts/sync-pi-package-symlinks.mjs` in a single Node process (with V8 compile caching enabled by default) and uses Pi's package resource resolver to symlink local development extensions, skills, prompts, and themes from top-level `pi-*` workspace packages into `~/.pi/agent/`; package-local `node_modules` resources referenced by Pi manifests are linked to top-level workspace packages first, so dev packages win over stale installed optional dependencies; index-based extensions are linked as directories, standalone package resources as files, and direct relative-import companion directories beside standalone files; local-only dev extensions use generated wrappers so their relative imports resolve from the source checkout; deprecated skills (SKILL.md `description` starting with `Deprecated`) are not linked, and existing links to them are removed; unrelated non-symlink conflicts are renamed to `.hardcoded.<timestamp>.bak`
- `dev/scripts/validate-skill-routing-fixtures.mjs` – validates development-only `tests/routing/*.json`; schema-only by default, with optional `--settings` or `--skill-root` target coverage

The symlink sync also links the same workspace skills into Pi Roam's `~/.config/pi/skills/` on the machine running the script (`PI_ROAM_SKILL_DIR` overrides this path). It uses the same filtering, backup, and stale-link cleanup as the TUI skill sync. This doesn't import TUI skills managed by other tools or sync TUI extensions, prompts, or themes to Roam. Preview both destinations with `dev/scripts/sync-pi-package-symlinks.sh --dry-run`; after syncing, check **Settings → Skills** in Roam with home folder skills enabled. Run `node --test dev/scripts/sync-pi-package-symlinks.test.mjs` to verify the sync against temporary directories.

The installer selection prompt uses Bash Readline, so you can use arrow keys, Backspace, and Delete to edit package numbers before submitting. Run `node dev/scripts/install-pi-add.test.mjs` to check registration, install failures, and interactive selection. The interactive checks require the util-linux `script` command for a pseudo-terminal and report a skip when it is unavailable.

## Pi Roam plugin development

The top-level `pi-roam-*` packages follow Forge's `src/` and `tests/` layout. Keep `plugin.json`, `package.json`, and the main documentation at the package root. Pi Roam discovers `src/plugin.ts` and the facet entry points beside it; runtime styles and assets also live in `src/`. Tests and their fixtures stay in `tests/` and are not packed. Screenshots and extra guides stay in `docs/`.

`plugin.json` defines the Pi Roam ID; `package.json` defines the npm name and the files to pack. Releases and `dev/scripts/bump-package-versions.sh` give both the same version; keep their descriptions aligned yourself. Do not add a TUI `pi` manifest. [Historical Thread Sidebar snapshots](dev/pi-roam/snapshots/README.md) are excluded from both sync and release.

From the checkout root, preview the live links, then apply them:

```bash
dev/scripts/sync-pi-package-symlinks.sh --roam-only --dry-run
dev/scripts/sync-pi-package-symlinks.sh --roam-only
pi-roam apply
pi-roam plugin list
```

Omit `--roam-only` to also run the existing TUI resource and shared skill sync. The plugin links go into the selected Pi’s own config plugin root (`pi-roam paths --json`, first `plugins` entry), not the machine-wide family root. For a named Pi, set `PI_ROAM_NAME` and pass `--pi <name>` to `pi-roam apply` and `pi-roam plugin list`. To use a Pi created with `--dir`, set `PI_ROAM_PLUGIN_DIR` to the first `plugins` path from `pi-roam --dir <path> paths --json` and pass the same `--dir` to the CLI checks. The script does not replace unmanaged plugins or install anything globally. It removes only its checkout’s stale plugin links. These links are registered by Pi Roam itself the next time you apply or start it.

If a published or old folder source for the same plugin ID is already installed, first record it with `pi-roam plugin sources`, finish any work that depends on the plugin, then remove that source (`pi-roam plugin remove <source>`). Removal leaves plugin data in place. Do not run both sources for the same ID. To switch back, remove the checkout link, apply, then reinstall the recorded source.

Edit sources in this checkout and run `pi-roam apply` to load changes. If a `package.json` change leaves a development plugin at **Needs install**, run `npm ci` from that package. On Pi Roam 1.10, if the mark persists, unlink just that package’s config symlink, apply, sync it again and apply once more. Do not delete the project directory or its plugin data.

For a release preflight, use Node.js 26.15.1 or newer (rather than the repository’s default Node version). From each package directory, run `npm ci`, `npm run check`, the test command in its development guide, and `npm pack --dry-run`. Publish `@firstpick/pi-utils` first when a plugin needs a new version of it: `npm ci` and an install from npm both take it from there. Then run `npm install` in the plugin, which adds the release's `integrity` to the lockfile. The shared test fixture copies plugin sources into a disposable directory without the dev `node_modules`, so Pi Roam resolves contracts from the running host. Check the packed plugin and its assets on a disposable Pi before publishing. No npm credentials are required for those checks.

## GitHub releases after npm publication

Use `/release-npm` at the Forge root or the repository wrapper above. Keep the npm confirmation and review the GitHub release separately. No local command pushes commits or creates GitHub tags.

1. After publication, review the new `dev/releases/YYYY.MM.DD.N.json` file alongside the package versions. The date is UTC and the sequence starts at 1. Only verified public npmjs.org uploads from top-level Forge packages qualify. A mixed run includes its successes. A retry omits versions already in a batch.
2. Edit `changes` for readers. The wrapper suggests conventional feature, performance, fix and breaking commit subjects since the previous version in each package manifest. Check for missing changes from uncommitted files, first releases, shared sources and migrations. Use `feat: ...`, `fix: ...` or `BREAKING CHANGE: ...` with migration instructions. Keep package names, versions and integrity values intact. Keep reports and logs private.
3. Commit the reviewed batch and version changes together. To preview the notes and verify the packages against public npm, run the following from the root, replacing the example filename. The preview writes any ZIP and SHA-256 file in the current directory and refuses to overwrite them. Keep both out of Git.

   ```sh
   python3 dev/scripts/forge_release.py --preview dev/releases/2026.12.20.1.json
   ```

4. **Adding the batch to main publishes the GitHub release.** Get publication approval before pushing or merging. Put workflow edits before or in the batch commit. The Actions token cannot tag historical commits across workflow changes. Keep the batch unchanged after its introducing commit. Watch the release job and check the tag, npm links and downloads.

The workflow targets the first main commit containing each new batch. It checks each manifest and the registry’s SHA-512 integrity, then creates a draft. For `@firstpick/agent-skills` it also verifies the downloaded npm tarball and [packages the portable ZIP](agent-skills/DEVELOPMENT.md#portable-zip). It checks every uploaded digest before publishing. A successful retry leaves a matching public release untouched. No npm credentials are used in Actions.

### Recover a partial release

- If a plan or check confirms a pending upload, it leaves the checkout unchanged. The run log directory contains `forge-batch.json` for recovery. The same backup is written before generating the public batch during publication. Review the package list, omit already recorded versions and copy the backup to the next unused batch filename. Add the missing notes. Older receipts without public access evidence need manual verification.
- If GitHub fails after npm succeeds, inspect the Actions error and rerun the failed job after resolving it. A matching draft resumes missing uploads and clears only empty, unfinished upload placeholders. Conflicting tags, notes or assets stop publication. Inspect them before taking further action. Never move a published tag or repeat an npm upload to fix GitHub.
- Run `python3 dev/scripts/test_forge_release.py` for the isolated Git, batch, ZIP and simulated GitHub recovery checks. The tests require Python 3.10+, Node.js and Git.

## Publishable artifact checks

First-party package manifests exclude generated caches, coverage and test reports, logs, editor settings, backups, local Python environments, local environment files, agent handoffs, and archived plans. These paths belong to local work. Keep shipped fixtures and resources outside the excluded paths, and use names such as `.env.example` for environment templates. The exclusion patterns live in each package's `files` array.

Both copies of `package-publishable-changes.sh` ignore the root manifest version and ordinary JSON object key order. Arrays and conditional `exports`/`imports` retain their declared order because reordering can change package behavior. Other file contents remain byte-sensitive, including Markdown and line endings. Dependency values, scripts, and other metadata remain significant.

Run the comparison and packaging regressions from the repository root.

```bash
node --test dev/scripts/package-publishable-changes.test.mjs
```

The tests exercise both shell helpers against real npm tarballs. They also copy tracked package sources into temporary directories, seed disposable files throughout the shipped directories, and require every package's tarball contents to match its clean copy. Lifecycle hooks stay disabled during this repository-wide exclusion check. The separate lifecycle fixture verifies that generated publishable resources still count as changes.

## Publish model

- Registry: **npm**
- Client: **npm** by default; publication uses Chromium browser approval and retained receipts to track npm processing without duplicate uploads
- Installation for users remains standard npm registry usage, e.g.:

```bash
pi install npm:@firstpick/pi-extension-notes
```
