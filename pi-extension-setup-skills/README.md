# Skills for Pi and OMP

Choose which skills Pi or OMP can use for a session, by default, or with a specific model.

![Interactive skill manager](https://unpkg.com/@firstpick/pi-extension-setup-skills/images/setup_skills_v0.1.3.png)

## What you can do

- Search skills and toggle a draft before saving or cancelling it.
- Save a session selection, global default, or exact provider/model profile.
- Apply the current model profile when you open the selector or send a prompt.
- Share resource defaults with Pi WebUI and compatible Pi T3 sessions.
- Keep native discovery restrictions, including sessions started with `--no-skills`.

## Install

```bash
pi install npm:@firstpick/pi-extension-setup-skills
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link this package from a local checkout and start a fresh session:

```bash
omp plugin link /path/to/pi-extension-setup-skills
```

Keep that checkout available. OMP creates a user-level link. The OMP adapter needs `@firstpick/pi-utils` 0.3.3, which must be published before this package can be released. Local verification uses the matching checkout.

## How to use it

Run `/skills` in Pi or `/firstpick-skills` in OMP, then choose where the selection applies:

- **Session only** changes the current session branch.
- **Global default** applies when no session or model selection overrides it.
- **Model default** applies to one exact provider/model pair.

With a compatible T3 launcher, save a global or model default here and send your next T3 message to apply it there. T3's current session choice takes precedence. Skill choices stay independent of tool choices: keeping T3's own tools available does not enable a disabled skill.

The resource list has separate **Name**, **Discovery**, and **Status** columns. Discovery shows how the host found the skill, such as `auto` or `native:user`, while Status shows `enabled` or `disabled`. The selected skill's description appears below the list. Type to fuzzy-search by name, discovery value, or description. Name matches appear first, then source matches, then description matches. Use the arrow keys to move, press `Enter` to toggle, `Ctrl+X` to disable all matching skills, `Ctrl+A` to enable all matching skills, and `Ctrl+S` to save. `Escape` returns to the previous setup screen. From the scope screen it closes the setup flow. `Ctrl+C` closes the entire setup flow immediately.

To keep all skills visible but move a group to the top, enter `enabled` or `disabled` as the whole search. Enter `auto` or `Pi built-in` to put an exact Discovery value first. If no skill has that value, the list stays in its original order. In these sort-only modes, **Ctrl+A and Ctrl+X affect all skills**, not just the group at the top.

## Before you start

Pi lists installed skills, including skills disabled in its settings. OMP lists only skills admitted by its native discovery settings. Restore a native-excluded skill in OMP's own configuration before selecting it here. OMP's `/skills` remains its registry command.

Selections apply to interactive sessions. Pi also supports compatible T3 RPC sessions. OMP RPC, ACP, print, and JSON modes retain native behavior.

Global and model defaults are deliberately shared with Pi and WebUI. Set `PI_WEBUI_SETTINGS_FILE` to a separate file before starting OMP if you want independent choices. Disabling a skill filters its advertised instructions and explicit access; it does not sandbox shell commands or erase instructions already in the conversation.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for scope precedence, storage, compatibility, and troubleshooting information.

## Related packages

[Skill Lifecycle](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-skill-lifecycle/README.md) · [Tool selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-tools/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
