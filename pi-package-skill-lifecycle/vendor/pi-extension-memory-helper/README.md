# Memory Helper

Save and find personal notes and per-skill observations from Pi or Oh My Pi (OMP).

## What you can do

- Save quick notes to a daily Markdown file.
- Keep separate observations for each skill without changing its package.
- Read, search and list local skill memory.
- Use slash commands yourself or let the agent call the six memory tools.

## Install

This helper is vendored in the lifecycle package. In Pi, install the parent:

```bash
pi install npm:@firstpick/pi-package-skill-lifecycle
```

For a standalone local copy in OMP, run `omp plugin link /absolute/path/to/pi-extension-memory-helper` and start a fresh session. Keep that directory and its dependencies available. Linking makes it available across projects; it does not install the enclosing lifecycle package.

## How to use it

Start with `/memory-helper-status` to check the target directory, then try:

```text
/remember Prefer short progress updates.
/memory-search progress
/skill-memory-add repo-explorer :: Compact results were enough for a structure audit.
/skill-memory-read repo-explorer
/skill-memory-search compact
/skill-memory-list
```

The agent can also use `remember_note`, `memory_search`, `skill_memory_add`, `skill_memory_read`, `skill_memory_search` and `skill_memory_list`.

## Keep it private

Memory stays in plain local files under `~/.pi/agent/memory`, shared by both hosts. Check the target before writing: `PI_CODING_AGENT_DIR` changes the agent directory and, in OMP, its configuration and sessions too. This helper does not enumerate OMP's native memory or migrate storage.

Do not store secrets, credentials or private customer data. Per-skill writes refuse likely secrets unless you explicitly approve the existing `allowSensitive=true` tool override. Daily notes have no automatic sensitive-content filter. Pattern matching cannot detect every secret.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for all commands, options, configuration, compatibility and troubleshooting. Contributors should use [DEVELOPMENT.md](DEVELOPMENT.md).
