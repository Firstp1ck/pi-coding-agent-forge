# Tools for Pi and OMP

Choose which tools Pi or OMP can use for a session, by default, or with a specific model.

![Interactive active-tool manager](https://unpkg.com/@firstpick/pi-extension-tools/images/tools_v0.1.2.png)

## What you can do

- List available tools, search names first, and sort by status or discovery keywords.
- Save a session selection and block tools excluded by your effective selection.
- Set a global default or an exact provider/model profile, applied before the next OMP prompt after a model change.
- Keep WebUI and TUI resource choices in sync.
- Use saved Pi tool choices in compatible T3 chat sessions while keeping T3's own tools available.

## Install

```bash
pi install npm:@firstpick/pi-extension-tools
```

For OMP 19.2.1:

```bash
omp plugin install npm:@firstpick/pi-extension-tools
```

Restart your host if the package does not appear in your current session.

## How to use it

Run `/tools` in Pi or `/firstpick-tools` in OMP, then choose where the selection applies:

- **Session only** changes the current session branch.
- **Global default** applies when no session or model selection overrides it.
- **Model default** applies to one exact provider/model pair.

With a compatible T3 launcher, save a global or model default here and send your next T3 message to apply it there. T3's current session choice takes precedence for Pi tools. T3's own tools stay available even when they are not in your saved selection.

The resource list has separate **Name**, **Discovery**, and **Status** columns. Discovery shows how your host found the tool, such as `auto`, while Status shows `enabled` or `disabled`. The selected tool's description appears below the list. Type to fuzzy-search by name, discovery value, or description. Name matches appear first, then source matches, then description matches. Use the arrow keys to move, press `Enter` to toggle, `Ctrl+X` to disable all matching tools, `Ctrl+A` to enable all matching tools, and `Ctrl+S` to save. `Escape` returns to the previous setup screen. From the scope screen it closes the setup flow. `Ctrl+C` closes the entire setup flow immediately.

In OMP, search `OMP built-in` for its built-in tools. To keep all tools visible but move a group to the top, enter `enabled`, `disabled`, `auto`, or `Pi built-in` as the whole search. The first two sort by Status; the others sort by Discovery. In these sort-only modes, **Ctrl+A and Ctrl+X affect all tools**, not just the group at the top.

## Before you start

Disabling a tool does not unload its extension or disconnect its servers. An enabled gateway can still call services behind it. In compatible T3 sessions, these selections do not disable T3's own tools or replace T3's permission checks. See [runtime behavior](TECHNICAL.md#runtime-behavior) for MCP guidance.

OMP reserves `/tools` for its own inspector. Use `/firstpick-tools` for saved scopes. OMP keeps its own ambient and safety tools available, including `report_issue`. An empty selection therefore does not mean OMP has no tools. Profiles apply to the next prompt after an OMP model change. See [OMP compatibility](TECHNICAL.md#omp-compatibility) for the host limits.

This extension owns Pi's TUI `/tools` command. WebUI presents the same saved scopes in its browser interface without registering another command.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for scope precedence, storage, compatibility, and troubleshooting information.

## Related packages

[Skill selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-setup-skills/README.md) · [Conditional system prompts](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-conditional-system-prompts/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
