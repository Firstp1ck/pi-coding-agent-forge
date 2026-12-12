# Firstpick Agent Skills

Pick reusable coding and writing workflows for a project and share them across Codex, Claude Code, Antigravity and other agents that read Agent Skills.

## What you can do

- Review an architecture, explore an unfamiliar repository or plan a refactor.
- Use the same review and Git workflows in several editors.
- Install a writing skill with its guides, or a research skill with its local helpers.
- Inspect a workflow before making it visible to an agent.

## Install

Use Node.js 22.20 or newer and start in a project with a package.json. The bundle is available as a local npm archive until its first registry release. Replace the path with the archive you received.

```sh
npm install -D --ignore-scripts skills@1.10.1 /path/to/firstpick-agent-skills-0.1.0.tgz
```

Once published, the equivalent registry command is `npm install -D --ignore-scripts skills@1.10.1 @firstpick/agent-skills`. Neither command enables skills by itself.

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

See the [advanced user reference](TECHNICAL.md) for selection, updates, compatibility and removal, or the [development guide](DEVELOPMENT.md) to build the archive.
