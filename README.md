# Pi Coding Agent Forge

Choose extensions, skills and themes for the [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent). Each package has its own install command and first steps.

**[Search the live catalog](https://firstp1ck.github.io/pi-coding-agent-forge/)** by task, package name or command, then filter by agent. Open **Setup & safety** on a card to check requirements before copying the install command.

Select a screenshot or illustrated example to enlarge it. Each illustration pairs a command or request with the result you can expect. Press Escape or choose **×** to return to the same card. The [practical guides](https://firstp1ck.github.io/pi-coding-agent-forge/#guides) walk you through tasks such as connecting from a phone, reviewing a plan and changing Pi’s colors.

[Full catalog](#find-what-you-need) · [Oh My Pi (OMP)](#use-this-checkout-with-omp) · [Portable skills](#use-portable-skills-in-other-agents)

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

### Packages

Packages bundle larger features, skill collections, themes, or related tools.

- **[Troubleshooting learnings for Pi](pi-package-learnings/README.md)** — Keep a durable, searchable record of troubleshooting lessons that Pi can reuse later.
- **[Natural Conversation Mode for Pi](pi-package-natural-conversation/README.md)** — Adds a voice-friendly conversation mode with strict limits on what Pi can do while listening.
- **[Agent memory skills](pi-package-prompts-agent-memory/README.md)** — Adds user-started skills for keeping long-term agent memory useful and tidy in Pi, OMP, Claude Code, Codex, and Antigravity.
- **[Code workflow skills](pi-package-prompts-code-workflows/README.md)** — Adds user-started skills for reviews, bug fixes, full plan implementation, issue work, incident triage, and comparing five landing-page design directions in Pi, OMP, Claude Code, Codex, and Antigravity.
- **[Git and PR skills](pi-package-prompts-git-pr/README.md)** — Adds user-started skills for commits, pull requests, and PR reviews in Pi, OMP, Claude Code, Codex, and Antigravity.
- **[Release and documentation skills](pi-package-prompts-release-docs/README.md)** — Adds user-started skills for release notes, announcements, README updates, and wiki updates in Pi, OMP, Claude Code, Codex, and Antigravity.
- **[Questionnaires for Pi](pi-package-questionnaire/README.md)** — Lets Pi ask clear single- and multiple-choice questions in the terminal and Web UI.
- **[Remote access for Pi Web UI](pi-package-remote-webui/README.md)** — Open an existing Pi Web UI safely to devices on a trusted local network.
- **[Skill lifecycle tools for Pi](pi-package-skill-lifecycle/README.md)** — Bundles the tools used to review, create, organize, and improve Pi skills.
- **[Theme bundle for Pi](pi-package-themes-bundle/README.md)** — Adds a collection of familiar color themes to Pi.
- **[Qt WebUI](pi-package-qt-webui/README.md)** — Use Pi in a Linux desktop window built with Quickshell and Qt Quick, with Markdown output, tool cards, extension dialogs, and transcript search.
- **[Pi Web UI](pi-package-webui/README.md)** — Use Pi from a local browser with tabs, streaming responses, uploads, model controls, Git helpers, and optional companion features.
- **[Writer for Pi](pi-package-writer/README.md)** helps you learn to write in small steps, then plan, draft, revise, and resume novels, light novels, serial fiction, and manga scripts with saved project notes.

### Extensions

Extensions add commands, tools, interface elements, or automatic behavior to Pi.

- **[Anthropic Auth Recovery for Pi](pi-extension-anthropic-auth-recovery/README.md)** — Helps you recover from a narrow class of Anthropic compatibility errors without changing anything automatically.
- **[ArchWiki Local for Pi and OMP](pi-extension-archwiki-local/README.md)** — Searches your local ArchWiki copy before reaching for the public web.
- **[Manual Git Review for Pi and OMP](pi-extension-aur-review/README.md)** — Records your approval or requested changes for an exact working-tree or staged Git snapshot.
- **[Bang Command Autocomplete for Pi](pi-extension-bang-command-autocomplete/README.md)** — Suggests shell commands when you type `!` or `!!` in Pi.
- **[Brave Search for Pi](pi-extension-brave-search/README.md)** — Lets Pi search the current web through the Brave Search API.
- **[BTW for Pi](pi-extension-btw/README.md)** — Ask a quick side question without derailing the main conversation.
- **[cd for Pi](pi-extension-cd/README.md)** — Makes changing directories in Pi faster with suggestions, history, and aliases.
- **[Codex Fast Mode for Pi](pi-extension-codex-fast-mode/README.md)** — Selects Normal, Fast, or GPT-6 Astra Ultrafast for subscription-backed Codex sessions.
- **[Conditional System Prompts for Pi](pi-extension-conditional-system-prompts/README.md)** — Loads only the extra system guidance that matches the current platform, model provider, and enabled tools.
- **[Cursor Composer for Pi](pi-extension-cursor-composer/README.md)** — Connects Cursor Composer 2.5 to Pi as both a model provider and an explicitly requested coding agent.
- **[DOCX for Pi](pi-extension-docx/README.md)** — Lets Pi inspect and carefully edit Word documents while keeping validation and rollback in the workflow.
- **[Feature System Prompt for Pi and OMP](pi-extension-feature-system-prompt/README.md)** — Recognizes feature requests and loads the feature workflow only when it is actually needed.
- **[Fish User Bash for Pi](pi-extension-fish-user-bash/README.md)** — Runs Pi’s `!` and `!!` commands through Fish instead of the default shell.
- **[Git Footer Status for Pi](pi-extension-git-footer-status/README.md)** — Shows Git state, token use, context use, and model information in Pi’s footer.
- **[Guided Git workflow for Pi](pi-extension-git-guided-workflow/README.md)** — Guides staged changes through message, commit, and push with explicit safety checks and confirmations.
- **[Grill Me for Pi](pi-extension-grill-me/README.md)** — Turns an early idea into a focused design interview so important decisions are made before implementation.
- **[GUI Testing for Pi](pi-extension-gui-testing/README.md)** — Lets Pi run your desktop app in a private container, SSH host, or cloud sandbox, click through it, and check screenshots without touching your desktop (in development).
- **[Hyprland Wiki Local for Pi and OMP](pi-extension-hyprland-wiki-local/README.md)** — Searches a local copy of the official Hyprland Wiki first.
- **[Image generation for Pi](pi-extension-image-generation/README.md)** lets you configure OpenRouter image defaults and privacy, choose a model, confirm the prompt, and save the image locally.
- **[Model Research for Pi](pi-extension-model-research/README.md)** — Compare any two model names with configured research workers, exchange evidence-linked reviews, and create an uninstalled skill draft with task-by-task model choices in Pi TUI or T3 Code.
- **[NixOS Wiki Local for Pi and OMP](pi-extension-nixos-wiki-local/README.md)** — Searches local NixOS and Nix documentation before using the public web.
- **[Notes for Pi](pi-extension-notes/README.md)** — Keep small local notes inside Pi and optionally use selected notes as operating rules.
- **[Plan Executor for Pi and OMP](pi-extension-plan-executor/README.md)** — Continues a PLAN.md checklist until completion, explicit stop or a bounded idle limit.
- **[Plan Mode Toggle for Pi](pi-extension-plan-mode-toggle/README.md)** — Adds a planning mode for thinking through a change before code is written.
- **[Quickshell Docs Local for Pi](pi-extension-quickshell-wiki-local/README.md)** lets Pi search the newest published Quickshell guides and API alongside core Qt references, with local citations and the `quickshell-local` skill.
- **[Raspberry Pi Wiki Local for Pi and OMP](pi-extension-raspberrypi-wiki-local/README.md)** — Searches a local Raspberry Pi documentation collection.
- **[Release AUR for Pi and OMP](pi-extension-release-aur/README.md)** — Guides AUR setup, review, and publishing with explicit safety checks and confirmation.
- **[Release npm for Pi and OMP](pi-extension-release-npm/README.md)** — Checks changed npm packages, shows live progress, and confirms publication while independent packages continue after failures.
- **[Deterministic review for Pi](pi-extension-review/README.md)** tracks which frozen file versions and line ranges a reviewer has read, resumes incomplete reviews, and saves findings with coverage reports.
- **[Reverse Last for Pi](pi-extension-reverse-last/README.md)** — Undo the most recent changes made through Pi’s write and edit tools.
- **[Safety Guard for Pi](pi-extension-safety-guard/README.md)** — Adds confirmation and path protection around commands and edits that could cause serious damage. Unsupported on stock OMP 19.2.1.
- **[Setup Skills for Pi](pi-extension-setup-skills/README.md)** — Choose which local Pi skills are enabled from one interactive list.
- **[Small Model Reliability for Pi](pi-extension-small-modal-reliability/README.md)** — Adds bounded task, evidence, scope, verification, and checkpoint-handoff controls for safer small-model work.
- **[Stats for Pi and OMP](pi-extension-stats/README.md)** — See where your session tokens and model costs are going over time.
- **[Subagent Review Diversity for Pi and OMP](pi-extension-subagent-minimum-fanout/README.md)** — Adds reviewer-diversity guidance when delegation tools are active, while preserving existing prompt context.
- **[Tech News for Pi and OMP](pi-extension-tech-news/README.md)** — Browse and save technology and security feeds from several sources.
- **[Todo Progress for Pi](pi-extension-todo-progress/README.md)** — Tracks multi-step work with live checklists and durable goals started by you or Pi.
- **[Tools for Pi](pi-extension-tools/README.md)** — Turn Pi tools on or off from an interactive selector.
- **[Upgrade Extensions for Pi and OMP](pi-extension-upgrade-extensions/README.md)** — Choose npm package updates inside either host, keeping OMP local links and marketplace plugins separate.
- **[Wiki Tools for Pi](pi-extension-wiki-tools/README.md)** — Create and maintain local documentation-search extensions from a reusable template.
- **[Workbook for Pi](pi-extension-workbook/README.md)** — Lets Pi inspect and carefully edit Excel workbooks with visual checks and validation, including user-approved macro edits on Windows.
- **[Workflows for Pi](pi-extension-workflows/README.md)** — Run saved, repeatable Pi workflows without putting all workflow logic in one large prompt.

### Skills

Skills give Pi a reusable workflow for a particular kind of work. You normally ask in plain language rather than calling a command.

- **[Acceptance Tester](pi-skill-acceptance-tester/README.md)** — Check whether substantial work is truly ready to release or hand off.
- **[Architecture Review](pi-skill-architecture-review/README.md)** — Design a new system from requirements, review a proposal or codebase, and choose module boundaries and design patterns.
- **[Backup Manager](pi-skill-backup-manager/README.md)** — Check backup health, test restore readiness, and find gaps before an emergency.
- **[Bug Reporter](pi-skill-bug-reporter/README.md)** — Turn a defect or failed test into a clear, reproducible bug report.
- **[Code Quality](pi-skill-code-quality/README.md)** — Review code for maintainability, plan or carry out a safe refactor or migration, or measure how a refactor changes complexity.
- **[Code Security](pi-skill-code-security/README.md)** — Look for security flaws, leaked secrets, risky dependencies, and unsafe coding patterns.
- **[Competitor Analysis](pi-skill-competitor-analysis/README.md)** — Compare products, tools, or approaches using clear criteria and practical trade-offs.
- **[Deep Research](pi-skill-deep-research/README.md)** — Find recurring user experiences across social sites and forums, check scientific claims against studies, or compare both.
- **[Deployment Automation](pi-skill-deployment-automation/README.md)** — Plan and review safer container deployments, updates, health checks, and rollbacks.
- **[Discover Software](pi-skill-discover-software/README.md)** — Find lesser-known open-source local apps across forges, Show HN, Reddit, and catalogues, with verbatim install/build steps and an interactive visual gallery.
- **[Desktop Visual Design](pi-skill-desktop-visual-design/README.md)** — Style desktop apps and Quickshell components with coherent palettes, states, spacing, typography, borders, and motion.
- **[Dolt Database Version Control](pi-skill-dolt-database-version-control/README.md)** — Evaluate or use Dolt when database history, branching, merging, or rollback matters.
- **[Explainer Video](pi-skill-explainer-video/README.md)** — Turn a few plain sentences into a short, captioned tutorial video of your app's screens.
- **[Extended GUI Review](pi-skill-review-extended/README.md)** — Test user workflows and recovery, have a separate agent verify and fix failures, then recheck with the finder and a fresh GUI reviewer.
- **[Feature Development Workflow](pi-skill-feature-development-workflow/README.md)** — Guide a feature from scope and planning through implementation, review, and completion.
- **[Frontend Design](pi-skill-frontend-design/README.md)** combines distinctive web design with expected interaction behavior, accessible controls, and failure recovery.
- **[HTML Report](pi-skill-html-report/README.md)** — Create polished, self-contained HTML reports for complex explanations and investigations.
- **[Lab QC Presentation Theme](pi-skill-lab-qc-presentation-theme/README.md)** — Create modern green presentations for chemical production and quality-control teams.
- **[Network Diagnostics](pi-skill-network-diagnostics/README.md)** — Troubleshoot DNS, routing, ports, firewalls, TLS, and general connectivity problems.
- **[Paper Summarizer](pi-skill-paper-summarizer/README.md)** — Read technical or academic papers and explain their findings, limits, and practical value.
- **[Patch MD](pi-skill-patch-md/README.md)** — Create and manage reproducible PATCH.md packages with validation and rollback guidance.
- **[Performance Boost](pi-skill-performance-boost/README.md)** — Find why software is slow or resource-heavy, compare fixes with their trade-offs, and on request chase a measured multi-x speedup.
- **[Project README](pi-skill-project-readme/README.md)** — Create, update, or review evidence-based project READMEs for the right audience.
- **[PR Writing](pi-skill-pr-writing/README.md)** — Write pull request titles and descriptions with outcome titles, concrete evidence, and stated limits.
- **[Repo Explorer](pi-skill-repo-explorer/README.md)** — Map an unfamiliar repository and return the files, symbols, risks, and evidence needed for the next step.
- **[Requirements engineering](pi-skill-requirements-engineering/README.md)** helps you find the problem behind feature requests, prepare interviews, turn notes into traceable requirements, and settle conflicts and changes with stakeholders.
- **[Research Orchestration](pi-skill-research-orchestration/README.md)** — Investigate engineering questions, score technology options for a real use case, or get a cited lookup with a clear supported/partial/conflicting/insufficient outcome.
- **[Rewrite in Rust](pi-skill-rust-rewrite/README.md)** — Assess and carry out Rust migrations with compatibility requirements, ownership analysis, and verification against the original.
- **[Sailfish OS](pi-skill-sailfishos/README.md)** — Diagnose and maintain Sailfish devices with capability checks, safer package workflows, and privacy-aware diagnostics.
- **[Server Audit](pi-skill-server-audit/README.md)** — Review a Linux server for exposed services, weak access controls, and practical hardening opportunities.
- **[Shoo Auth](pi-skill-shoo-auth/README.md)** — Implement or troubleshoot Shoo Google sign-in in browser applications.
- **[Spec vs Impl Checker](pi-skill-spec-vs-impl-checker/README.md)** — Check whether code actually matches a specification, plan, README, or issue.
- **[Stop Slop](pi-skill-stop-slop/README.md)** checks prose with deterministic style scores, flagged passages, and before/after comparisons, with or without Unslop.
- **[Subagent Governance](pi-skill-subagent-governance/README.md)** — Keep delegated agent work properly scoped, isolated, reviewed, and safely retried.
- **[T3 Environment Setup](pi-skill-t3-environment-setup/README.md)** — Load saved hosts, check T3 and Tailscale, preserve existing services, and pair through HTTPS Remote links.
- **[Tauri Django React](pi-skill-tauri-django-react/README.md)** — Build and troubleshoot desktop apps that combine Tauri, Django, and React.
- **[Tech Debt Tracker](pi-skill-tech-debt-tracker/README.md)** — Find, group, and prioritize technical debt so cleanup work becomes actionable.
- **[Test Plan Generator](pi-skill-test-plan-generator/README.md)** — Turn a change or specification into a prioritized, practical test plan.
- **[UI Comparison](pi-skill-ui-comparison/README.md)** — Compare screens across apps, versions, themes, sizes or designs and verify UI fixes with an independent reviewer.
- **[Unslop](pi-skill-unslop/README.md)** — Strip AI writing tells from prose and restore a human voice.
- **[Vulnerability Scanner](pi-skill-vulnerability-scanner/README.md)** — Check software, containers, and services for known vulnerabilities and explain the risk.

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

Start with [Codex](https://firstp1ck.github.io/pi-coding-agent-forge/agents/codex/), [Claude Code](https://firstp1ck.github.io/pi-coding-agent-forge/agents/claude-code/), [Antigravity](https://firstp1ck.github.io/pi-coding-agent-forge/agents/antigravity/), [GitHub Copilot](https://firstp1ck.github.io/pi-coding-agent-forge/agents/github-copilot/) or [Cursor](https://firstp1ck.github.io/pi-coding-agent-forge/agents/cursor/). The [compatibility guide](https://firstp1ck.github.io/pi-coding-agent-forge/agents/) also covers OpenCode, Cline, Kiro CLI, Qwen Code and Grok Build CLI. Check which clients were tested, then search for a task and try one skill.

[Firstpick Agent Skills](agent-skills/README.md) is [available on npm](https://www.npmjs.com/package/@firstpick/agent-skills). It includes portable workflows and selected helpers. Native extension tools, approvals and session controls still require their original host.

For manual installation, check the [skills download](https://firstp1ck.github.io/pi-coding-agent-forge/packages/agent-skills/#download) and [verify the ZIP](agent-skills/TECHNICAL.md#manual-installation) before copying a skill. [GitHub Releases](https://github.com/Firstp1ck/pi-coding-agent-forge/releases) lists package updates and downloads.

For npm installation, start in a trusted project with a `package.json`, npm and [a supported, patched Node.js version](TECHNICAL.md#compatibility). Skip this setup if you already use the same skill through Pi or OMP.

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
