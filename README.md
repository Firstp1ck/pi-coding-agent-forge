# Pi Coding Agent Forge

Choose extensions, skills and themes for the [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent), or pick a [Pi Roam plugin](#pi-roam-plugins). Each package has its own install command and first steps.

**[Search the live catalog](https://paf.firstpick.dev/)** by task, package name or command, then filter by agent. Open **Setup & safety** on a card to check requirements before copying the install command.

Select a screenshot or illustrated example to enlarge it. Each illustration pairs a command or request with the result you can expect. Press Escape or choose **×** to return to the same card. The [practical guides](https://paf.firstpick.dev/#guides) walk you through tasks such as connecting from a phone, reviewing a plan and changing Pi’s colors.

[Full catalog](#find-what-you-need) · [Oh My Pi (OMP)](#use-this-checkout-with-omp) · [Portable skills](#use-portable-skills-in-other-agents)

## Install the portable skills bundle

Review [the installer](install.sh), then run this from any directory with `curl`, `sh`, npm and [a supported, patched Node.js version](TECHNICAL.md#compatibility).

```sh
curl -fsSL https://paf.firstpick.dev/install.sh | sh
```

The installer stores the bundle in your user data directory without enabling any skills. [Find and use the installed skills](agent-skills/TECHNICAL.md#user-installation).

## What would you like to do?

| I want to… | Open the guide |
| --- | --- |
| Use Pi in a browser | [Pi Web UI](pi-package-webui/README.md) |
| Connect from a phone on a trusted network | [Remote Web UI](pi-package-remote-webui/README.md) |
| Remember how I fixed a problem | [Learnings](pi-package-learnings/README.md) |
| Search the web from Pi | [Brave Search](pi-extension-brave-search/README.md) |
| Question a plan before writing code | [Grill Me](pi-extension-grill-me/README.md) |
| Edit a Word document | [DOCX](pi-extension-docx/README.md) |
| Design a web interface | [Frontend Design](pi-skill-frontend-design/README.md) |
| Change Pi's colors | [Theme bundle](pi-package-themes-bundle/README.md) |

## Start here

To try Pi Web UI, first [check your Node.js version](TECHNICAL.md#compatibility) and configure a model and credentials in Pi.

> **Keep the Web UI local.** Anyone who can reach it can read saved sessions, change files and run commands with your agent's permissions. Keep the default address (`127.0.0.1`). Never expose it directly to an untrusted network.

Install the package from your shell.

```bash
pi install npm:@firstpick/pi-package-webui
```

Restart Pi and enter `/webui-start` at the Pi prompt. Your browser should open the chat. If it stays closed, run `/webui-status` and open the local address it shows.

For another task, choose a package in the catalog and open its guide for the exact install command. Most packages use this pattern, with `<package-name>` replaced by the name from the guide.

```bash
pi install npm:@firstpick/<package-name>
```

Install only the packages you need.

## Find what you need

### Pi Roam plugins

These are for Pi Roam, not the Pi terminal agent. Install them with `pi-roam plugin install`, using the source listed in each guide.

- **[Benchmark Guard](pi-roam-benchmark-guard/README.md)** — Add an opt-in, model-based approval check for tool calls in a disposable benchmark session.
- **[Cite](pi-roam-cite/README.md)** — Quote selected text from an answer in your next prompt, or open a side chat about it.
- **[Message Actions](pi-roam-message-actions/README.md)** — Fork a session from any answer, go back to one of your messages and edit it, copy a prompt, or run an answer’s shell commands in a terminal.
- **[Overview](pi-roam-overview/README.md)** — See a Coding session’s workspace, Git state and project actions in an overlay on the chat, and show or hide a terminal drawer and a right panel.
- **[People Chat](pi-roam-people-chat/README.md)** — Chat with the other people in a session in an encrypted window the agent doesn’t read, and send it only the messages you pick.
- **[Prompt Rail](pi-roam-prompt-rail/README.md)** — See every prompt of a long chat as a short line at its left edge, look at it with the start of its answer, and go to it.
- **[Questionnaire](pi-roam-questionnaire/README.md)** — Let agents ask you several questions at once in a panel above the message field, and wait for your answers.
- **[Scoped Models](pi-roam-scoped-models/README.md)** — Star your favorite models and pick one with its reasoning level in a single window, instead of scrolling through every model.
- **[Session Titles](pi-roam-session-titles/README.md)** — Title a new Coding session automatically after its first prompt, and regenerate the title when you want.
- **[Themes](pi-roam-themes/README.md)** — Use the Forge themes in Pi Roam, one for light mode and one for dark mode, make your own, and set contrast and fonts.
- **[Thread Sidebar](pi-roam-thread-sidebar/README.md)** — Switch Coding to a flat thread list with drafts, working, snoozed and settled sessions.
- **[Usage](pi-roam-usage/README.md)** — See what Codex, Claude Code, Antigravity, Pi and Pi Roam used, what it would cost at API prices, and what is left of your subscriptions’ limits.

### Packages

Packages bundle larger features, skill collections, themes, or related tools.

- **[Troubleshooting learnings for Pi](pi-package-learnings/README.md)** — Save troubleshooting fixes in a searchable record so Pi can reuse them later.
- **[Natural Conversation Mode for Pi](pi-package-natural-conversation/README.md)** — Talk to Pi and hear its replies. Pi limits which tools it can use while listening.
- **[Agent memory skills](pi-package-prompts-agent-memory/README.md)** — Search, prune and update long-term agent memory on request in Pi, OMP, Claude Code, Codex and Antigravity.
- **[Code workflow skills](pi-package-prompts-code-workflows/README.md)** — Start a code review, work through a plan, fix an issue or compare five landing page designs. You choose when each skill runs.
- **[Git and PR skills](pi-package-prompts-git-pr/README.md)** — Turn a staged diff into a commit message, suggest a branch name or draft a pull request for review.
- **[Release and documentation skills](pi-package-prompts-release-docs/README.md)** — Draft release notes and announcements from your changes, then update the README or wiki when you ask.
- **[Questionnaires for Pi](pi-package-questionnaire/README.md)** — Answer single- and multiple-choice questions from Pi in the terminal and Web UI.
- **[Remote access for Pi Web UI](pi-package-remote-webui/README.md)** — Share a running Pi Web UI with phones and other devices on a trusted local network.
- **[Skill lifecycle tools for Pi](pi-package-skill-lifecycle/README.md)** — Audit, evaluate, draft and refine Pi skills without enabling new drafts automatically.
- **[Theme bundle for Pi](pi-package-themes-bundle/README.md)** — Switch Pi to familiar color themes such as Tokyo Night and Nord.
- **[Qt WebUI](pi-package-qt-webui/README.md)** — Use Pi in a Linux desktop window built with Quickshell and Qt Quick, with Markdown output, tool cards, dialogs and transcript search.
- **[Pi Web UI](pi-package-webui/README.md)** — Use Pi in a local browser with tabs, streaming replies, file uploads, model controls, Git helpers and optional companion tools.
- **[Writer for Pi](pi-package-writer/README.md)** — Learn to write in small steps, then plan, draft, revise and resume novels, light novels, serial fiction and manga scripts with saved project notes.

### Extensions

Extensions add commands, tools, interface elements, or automatic behavior to Pi.

- **[Anthropic Auth Recovery for Pi](pi-extension-anthropic-auth-recovery/README.md)** — Inspect a narrow set of Anthropic compatibility errors and draft a recovery plan without changing anything automatically.
- **[ArchWiki Local for Pi and OMP](pi-extension-archwiki-local/README.md)** — Search your local ArchWiki copy before falling back to the web.
- **[Manual Git Review for Pi and OMP](pi-extension-aur-review/README.md)** — Review an exact working-tree or staged Git snapshot and record your approval or requested changes.
- **[Bang Command Autocomplete for Pi](pi-extension-bang-command-autocomplete/README.md)** — Autocomplete shell commands when you type `!` or `!!` in Pi.
- **[Brave Search for Pi](pi-extension-brave-search/README.md)** — Search the web from Pi through the Brave Search API.
- **[BTW for Pi](pi-extension-btw/README.md)** — Ask a quick side question without interrupting the main conversation.
- **[cd for Pi](pi-extension-cd/README.md)** — Change directories in Pi using path suggestions, history and saved aliases.
- **[Codex Fast Mode for Pi](pi-extension-codex-fast-mode/README.md)** — Set a starting speed and per-model preferences for subscription-backed Codex sessions in Pi and OMP.
- **[Conditional System Prompts for Pi](pi-extension-conditional-system-prompts/README.md)** — Load extra system guidance only when it matches your OS, model provider and enabled tools.
- **[Cursor Composer for Pi](pi-extension-cursor-composer/README.md)** — Use Cursor Composer 2.5 in Pi as a model provider or send it a coding task when you ask explicitly.
- **[DOCX for Pi](pi-extension-docx/README.md)** — Inspect and edit Word documents with layout checks, validation and rollback.
- **[Feature System Prompt for Pi and OMP](pi-extension-feature-system-prompt/README.md)** — Detect feature requests and load the feature workflow only when needed. Routine edits stay untouched.
- **[Fish User Bash for Pi](pi-extension-fish-user-bash/README.md)** — Run Pi's `!` and `!!` commands through Fish instead of the default shell.
- **[Git Footer Status for Pi](pi-extension-git-footer-status/README.md)** — Show Git status, token counts, context usage and the active model in Pi's footer.
- **[Guided Git workflow for Pi](pi-extension-git-guided-workflow/README.md)** — Walk staged changes through commit message, commit and push with safety checks and explicit confirmation.
- **[Grill Me for Pi](pi-extension-grill-me/README.md)** — Stress-test an early idea with a design interview so you settle key decisions before coding.
- **[GUI Testing for Pi](pi-extension-gui-testing/README.md)** — Planned support for testing desktop apps in a private container, on an SSH host or in a cloud sandbox. The extension is still in development.
- **[Hyprland Wiki Local for Pi and OMP](pi-extension-hyprland-wiki-local/README.md)** — Search a local copy of the Hyprland Wiki before reaching for the web.
- **[Image generation for Pi](pi-extension-image-generation/README.md)** — Send an approved prompt to OpenRouter and save the generated image locally. Check the model, cost and preview settings first.
- **[Loop Guard for Pi](pi-extension-loop-guard/README.md)** — Stop a local model that repeats itself and continue the task from its notes.
- **[Model Research for Pi](pi-extension-model-research/README.md)** — Compare any two model names with configured workers, cross-check their evidence and save an uninstalled model-selection skill draft in Pi TUI or T3 Code.
- **[NixOS Wiki Local for Pi and OMP](pi-extension-nixos-wiki-local/README.md)** — Search local NixOS and Nix docs before falling back to the web.
- **[Notes for Pi](pi-extension-notes/README.md)** — Keep short local notes inside Pi and turn selected notes into operating rules when you want.
- **[Plan Executor for Pi and OMP](pi-extension-plan-executor/README.md)** — Work through a PLAN.md checklist until it finishes, you stop it or it hits an idle limit.
- **[Plan Mode Toggle for Pi](pi-extension-plan-mode-toggle/README.md)** — Switch to planning mode so you can review a change before Pi writes code.
- **[Quickshell Docs Local for Pi](pi-extension-quickshell-wiki-local/README.md)** — Search local Quickshell guides, API docs and core Qt references with versioned citations and the `quickshell-local` skill.
- **[Raspberry Pi Wiki Local for Pi and OMP](pi-extension-raspberrypi-wiki-local/README.md)** — Search a local copy of the Raspberry Pi docs.
- **[Release AUR for Pi and OMP](pi-extension-release-aur/README.md)** — Check, review and publish AUR packages with safety checks and explicit confirmation.
- **[Release npm for Pi and OMP](pi-extension-release-npm/README.md)** — Check changed npm packages, watch live progress and confirm publication while independent packages keep going after a failure.
- **[Deterministic review for Pi](pi-extension-review/README.md)** — Track which frozen file versions and line ranges a reviewer read, resume unfinished reviews and save findings with coverage reports.
- **[Reverse Last for Pi](pi-extension-reverse-last/README.md)** — Undo the most recent changes made by Pi's write and edit tools.
- **[Safety Guard for Pi](pi-extension-safety-guard/README.md)** — Prompt before risky shell commands and protect key files from unapproved edits. Unsupported on stock OMP 19.2.1.
- **[Setup Skills for Pi](pi-extension-setup-skills/README.md)** — Choose which skills Pi or OMP can use for this session, by default or with a specific model.
- **[Small Model Reliability for Pi](pi-extension-small-modal-reliability/README.md)** — Keep smaller models within a declared scope using evidence logs, explicit confirmations, verification gates and saved checkpoints.
- **[Stats for Pi and OMP](pi-extension-stats/README.md)** — Track session token usage and model costs over time.
- **[Subagent Review Diversity for Pi and OMP](pi-extension-subagent-minimum-fanout/README.md)** — Guide delegated reviews toward separate model providers when available without dropping existing prompt context or blocking fallbacks.
- **[Tech News for Pi and OMP](pi-extension-tech-news/README.md)** — Browse and save tech and security news from several feeds.
- **[Todo Progress for Pi](pi-extension-todo-progress/README.md)** — Follow multi-step work with live checklists and saved goals started by you or Pi.
- **[Tools for Pi](pi-extension-tools/README.md)** — Turn Pi tools on or off from an interactive list.
- **[Upgrade Extensions for Pi and OMP](pi-extension-upgrade-extensions/README.md)** — Pick npm package updates inside Pi or OMP while leaving OMP local links and marketplace plugins untouched.
- **[Wiki Tools for Pi](pi-extension-wiki-tools/README.md)** — Build and maintain local docs-search extensions from a reusable template.
- **[Workbook for Pi](pi-extension-workbook/README.md)** — Inspect and edit Excel workbooks with visual checks and validation, plus user-approved macro edits on Windows.
- **[Workflows for Pi](pi-extension-workflows/README.md)** — Run saved, repeatable Pi workflows from files with progress tracking, pause, resume and retries.

### Skills

Skills give Pi a reusable workflow for a particular kind of work. You normally ask in plain language rather than calling a command.

- **[Acceptance Tester](pi-skill-acceptance-tester/README.md)** — Check whether completed work meets its acceptance gates before you release or hand it off.
- **[Architecture Review](pi-skill-architecture-review/README.md)** — Design a system from requirements, review a proposal or codebase and pick module boundaries and patterns.
- **[Backup Manager](pi-skill-backup-manager/README.md)** — Check backup health, plan a trial restore and catch missing coverage before an outage.
- **[Bug Reporter](pi-skill-bug-reporter/README.md)** — Turn a bug or failed test into a clear report with reproduction steps.
- **[Code Quality](pi-skill-code-quality/README.md)** — Review code for maintainability, run a behavior-preserving refactor or migration and measure complexity changes.
- **[Code Security](pi-skill-code-security/README.md)** — Scan a codebase for security bugs, leaked secrets, risky dependencies and unsafe patterns.
- **[Competitor Analysis](pi-skill-competitor-analysis/README.md)** — Compare competing products, tools or approaches on explicit criteria and real trade-offs.
- **[Deep Research](pi-skill-deep-research/README.md)** — Collect recurring user reports across forums and social sites, check scientific claims against studies or compare both.
- **[Deployment Automation](pi-skill-deployment-automation/README.md)** — Plan and review container deployments, upgrades, health checks and rollback steps.
- **[Discover Software](pi-skill-discover-software/README.md)** — Find lesser-known open-source local apps across code forges, Show HN, Reddit and directories, with exact install steps and an HTML gallery.
- **[Desktop Visual Design](pi-skill-desktop-visual-design/README.md)** — Style desktop apps and Quickshell components using palette, state, spacing, type and motion tokens pulled from your theme.
- **[Dolt Database Version Control](pi-skill-dolt-database-version-control/README.md)** — Evaluate or use Dolt for SQL database branching, merging, diffs and rollback.
- **[Explainer Video](pi-skill-explainer-video/README.md)** — Turn a short brief into a captioned MP4 walkthrough of your app rendered locally.
- **[Extended GUI Review](pi-skill-review-extended/README.md)** — Test GUI workflows and recovery, send failures to a separate fixer, then recheck with the original finder and a fresh reviewer.
- **[Feature Development Workflow](pi-skill-feature-development-workflow/README.md)** — Take a larger feature from scope and compatibility checks through planning, implementation and review.
- **[Frontend Design](pi-skill-frontend-design/README.md)** — Design and fix web interfaces with accessible controls, complete user flows and clear failure recovery.
- **[Hyprland Quickshell App](pi-skill-hyprland-quickshell-app/README.md)** — Plan, build, review, tune and document a Quickshell app for Hyprland that matches your existing bar and widgets.
- **[HTML Report](pi-skill-html-report/README.md)** — Build a self-contained HTML report with tables, diagrams and section links for complex investigations or guides.
- **[Lab QC Presentation Theme](pi-skill-lab-qc-presentation-theme/README.md)** — Build green slide decks for chemical production and quality-control teams.
- **[Network Diagnostics](pi-skill-network-diagnostics/README.md)** — Diagnose DNS, routing, port, firewall, TLS and connectivity failures.
- **[Paper Summarizer](pi-skill-paper-summarizer/README.md)** — Read a technical or academic paper and pull out its findings, methodology limits and practical takeaways.
- **[Patch MD](pi-skill-patch-md/README.md)** — Create and apply reproducible PATCH.md packages with checksum checks and rollback steps.
- **[Performance Boost](pi-skill-performance-boost/README.md)** — Profile slow code, compare possible fixes and measure the result on the same workload.
- **[Project README](pi-skill-project-readme/README.md)** — Write, update or review a project README grounded in verified local files and commands.
- **[PR Writing](pi-skill-pr-writing/README.md)** — Write short pull request titles and descriptions with concrete verification results and stated limits.
- **[Repo Explorer](pi-skill-repo-explorer/README.md)** — Map an unfamiliar repository and return the exact files, symbols and risks you need next.
- **[Requirements engineering](pi-skill-requirements-engineering/README.md)** — Find the problem behind feature requests, prepare stakeholder interviews, write traceable requirements and resolve scope changes.
- **[Research Orchestration](pi-skill-research-orchestration/README.md)** — Research engineering questions, score libraries or tools for your use case or run a cited fact lookup with an explicit verdict.
- **[Rewrite in Rust](pi-skill-rust-rewrite/README.md)** — Plan, build and verify a Rust rewrite against the original implementation while keeping behavior intact.
- **[Sailfish OS](pi-skill-sailfishos/README.md)** — Diagnose and maintain Sailfish OS devices with capability checks, safer package updates and privacy-aware logs.
- **[Server Audit](pi-skill-server-audit/README.md)** — Audit a Linux server for exposed ports, weak SSH or user permissions and practical hardening fixes.
- **[Shoo Auth](pi-skill-shoo-auth/README.md)** — Set up or debug Shoo Google sign-in, PKCE callbacks and server-side token checks in browser apps.
- **[Spec vs Impl Checker](pi-skill-spec-vs-impl-checker/README.md)** — Compare a spec, plan, README or issue against the code and tests, and report drift or unverified checks.
- **[Stop Slop](pi-skill-stop-slop/README.md)** — Lint English prose locally for AI style tells with exact flagged lines and before/after scores, with or without Unslop.
- **[Subagent Governance](pi-skill-subagent-governance/README.md)** — Scope, isolate, review and retry delegated subagent work without overlapping edits.
- **[T3 Environment Setup](pi-skill-t3-environment-setup/README.md)** — Set up or reconnect remote T3 Code hosts over SSH and Tailscale HTTPS without breaking existing services.
- **[Tauri Django React](pi-skill-tauri-django-react/README.md)** — Build and debug Tauri, Django and React desktop apps across backend startup, CORS, themes and packaging.
- **[Tech Debt Tracker](pi-skill-tech-debt-tracker/README.md)** — Group and prioritize technical debt by maintenance cost and risk so cleanup fits your backlog.
- **[Test Plan Generator](pi-skill-test-plan-generator/README.md)** — Turn a spec, change or bug fix into a risk-ordered test plan with explicit coverage gaps.
- **[UI Comparison](pi-skill-ui-comparison/README.md)** — Compare rendered UIs side by side across themes, viewports or revisions and verify fixes with an independent reviewer.
- **[Unslop](pi-skill-unslop/README.md)** — Strip formulaic AI phrasing from prose and rewrite it in a natural voice.
- **[Vulnerability Scanner](pi-skill-vulnerability-scanner/README.md)** — Check packages, containers and services for known CVEs and rank the fixes by risk.

### Deprecated skills

These packages stay available for existing installs but are no longer maintained. Install the replacement instead.

- **[Design Patterns](pi-skill-design-patterns/README.md)** — merged into [Architecture Review](pi-skill-architecture-review/README.md).
- **[Performance Optimizer](pi-skill-performance-optimizer/README.md)** — merged into [Performance Boost](pi-skill-performance-boost/README.md).
- **[Refactoring Advisor](pi-skill-refactoring-advisor/README.md)** — merged into [Code Quality](pi-skill-code-quality/README.md).
- **[Tech Deep Dive](pi-skill-tech-deep-dive/README.md)** — merged into [Research Orchestration](pi-skill-research-orchestration/README.md).

### Local patch packages

- **Native Tasks for Pi in T3** is a reviewed PATCH.md v2 package for compatible Linux desktop updates, with explicit approval, offline verification and receipt-based rollback. Keep the complete delivered package under T3's configuration, outside userdata. See the [patch storage and update guidance](pi-skill-patch-md/TECHNICAL.md#where-app-patches-are-saved).

### Shared utilities

These are building blocks for package authors and are usually installed indirectly.

- **[Shared Pi extension utilities](pi-utils/README.md)** — Shared building blocks used by Firstpick’s Pi extensions. Most users do not need to install this package directly.

<a id="use-skills-in-codex-claude-code-and-antigravity"></a>

## Use portable skills in other agents

Start with [Codex](https://paf.firstpick.dev/agents/codex/), [Claude Code](https://paf.firstpick.dev/agents/claude-code/), [Antigravity](https://paf.firstpick.dev/agents/antigravity/), [GitHub Copilot](https://paf.firstpick.dev/agents/github-copilot/) or [Cursor](https://paf.firstpick.dev/agents/cursor/). The [compatibility guide](https://paf.firstpick.dev/agents/) also covers OpenCode, Cline, Kiro CLI, Qwen Code and Grok Build CLI. Check which clients were tested, then search for a task and try one skill.

[Firstpick Agent Skills](agent-skills/README.md) is [available on npm](https://www.npmjs.com/package/@firstpick/agent-skills). It includes portable workflows and selected helpers. Native extension tools, approvals and session controls still require their original host.

For manual installation, check the [skills download](https://paf.firstpick.dev/packages/agent-skills/#download) and [verify the ZIP](agent-skills/TECHNICAL.md#manual-installation) before copying a skill. [GitHub Releases](https://github.com/Firstp1ck/pi-coding-agent-forge/releases) lists package updates and downloads.

For a project-local install, start in a trusted project with a `package.json`, npm and [a supported, patched Node.js version](TECHNICAL.md#compatibility). Skip this setup if you already use the same skill through Pi or OMP.

Install the bundle in the project and inspect Architecture Review before enabling it.

```bash
npm install -D --ignore-scripts skills @firstpick/agent-skills
npx --offline firstpick-skills --show architecture-review
```

Review any scripts the skill uses. Skills run with your agent's permissions and some can change files or use paid services. Other agents that read the same project directory may also discover these skills. Keep the `--include` filter so you only enable the skill you chose.

```bash
npx --offline skills sync -a codex claude-code antigravity --include '@firstpick/agent-skills#architecture-review' --no-remote --no-cleanup -y
```

Open a fresh session in the project and ask your agent to use `architecture-review` to check one design decision. See the [compatibility notes](agent-skills/TECHNICAL.md#scope-and-requirements) for shared directories and which agents have been verified.

If you prefer to install only the self-contained Architecture Review package, use these commands instead of the bundle setup.

```bash
npm install -D --ignore-scripts skills@1.10.1 @firstpick/pi-skill-architecture-review
npx --offline skills sync -a codex claude-code antigravity --include '@firstpick/pi-skill-architecture-review' --no-remote --no-cleanup -y
```

## Use this checkout with OMP

Pi and Oh My Pi (OMP) keep separate package links. Check the package guide for OMP support and any setup it needs. For example, the [theme bundle](pi-package-themes-bundle/README.md) needs a separate palette installation.

On OMP 19.2.1, the link applies to your user across projects. Keep the checkout at its current path. To try Acceptance Tester, run these commands from the repository root.

```bash
omp plugin link "$PWD/pi-skill-acceptance-tester"
omp read skill://acceptance-tester
```

The second command displays the skill instructions. Start a fresh OMP session to use the skill in a conversation.

The [compatibility report](omp.md) records support for 86 of 100 package declarations on stock OMP 19.2.1 on Linux. Check the report for version limits and later changes, including merged skills that still need verification. Eleven packages require [features missing or broken in that version](omp.md#documented-stock-host-exclusions). The unfinished OMP versions of Image Generation, Small Model Reliability and Workflows were left out of this release separately. All fourteen remain in the Pi catalog and its regression inventory.

## Technical and contributor information

See [TECHNICAL.md](TECHNICAL.md) for package types, installation, and compatibility. Contributors can use [DEVELOPMENT.md](DEVELOPMENT.md) for repository layout, authoring standards, release tooling, and maintenance.
