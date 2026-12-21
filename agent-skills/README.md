# Firstpick Agent Skills

Pick reusable coding and writing workflows for a project and share them across Codex, Claude Code, Antigravity and other agents that read Agent Skills.

Choose a setup guide with a first task for [Codex](https://firstp1ck.github.io/pi-coding-agent-forge/agents/codex/), [Claude Code](https://firstp1ck.github.io/pi-coding-agent-forge/agents/claude-code/) or [Antigravity](https://firstp1ck.github.io/pi-coding-agent-forge/agents/antigravity/). You can use these skills without installing Pi.

## What you can do

- Review an architecture, explore an unfamiliar repository or plan a refactor.
- Use the same review and Git workflows in several editors.
- Install a writing skill with its guides, or a research skill with its local helpers.
- Inspect a workflow before making it visible to an agent.
- Copy individual skills from the portable ZIP without installing npm packages.

## Install

Use Node.js 22.20 or newer and start in a project with a package.json. Install the published bundle and the skills CLI as development dependencies.

```sh
npm install -D --ignore-scripts skills @firstpick/agent-skills
```

This downloads the bundle without running lifecycle scripts. Enable the skills you want in the next step.

### Install without npm

Check [GitHub Releases](https://github.com/Firstp1ck/pi-coding-agent-forge/releases) for a `firstpick-agent-skills` ZIP and its SHA-256 file. [Verify the download](TECHNICAL.md#manual-installation), extract it outside your project and review the skill and scripts before copying a folder. Some helpers still require Node.js or Python.

## Try one skill

List the review skills, then read one in full.

```sh
npx --offline firstpick-skills review
npx --offline firstpick-skills --show architecture-review
```

To enable that skill for the current project, run the following command. Keep the filter each time you sync. An unfiltered sync can enable every skill from your dependencies.

```sh
npx --offline skills sync -a codex claude-code antigravity --include '@firstpick/agent-skills#architecture-review' --no-remote --no-cleanup -y
```

Open a fresh session in this project. In Codex, start with `$architecture-review`. In Claude Code, use `/architecture-review`. In Antigravity, ask for the skill by name.

> Use architecture-review to trace how a new payment provider would fit into this repository. Identify the callers that would need to change and suggest one test. Leave files unchanged.

## Before you start

Review instructions and scripts before enabling them. They use your agent's permissions. Some workflows write files, call services or consume paid quota when invoked. Keep credentials out of prompts. Other agents that read the same project skills may discover them too.

This bundle supplies instructions and selected helpers. Native Pi and OMP commands, approval checks, session hooks and interfaces stay in their original packages. Existing Pi and OMP users can keep their current installation.

## Technical details

See the [advanced user reference](TECHNICAL.md) for selection, updates, compatibility and removal, or the [development guide](DEVELOPMENT.md) for local packaging and contributor details.

## Related packages

[Architecture Review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-architecture-review/README.md) · [Git and PR skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-git-pr/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
