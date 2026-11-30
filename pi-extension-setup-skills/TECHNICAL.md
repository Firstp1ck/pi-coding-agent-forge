# Technical reference: Skills for Pi and OMP

Advanced user setup, configuration, compatibility, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Command

`/skills` in Pi and `/firstpick-skills` in OMP open the scope chooser in an interactive terminal:

1. **Session only**
2. **Global default**
3. **Model default**

Session choices take precedence over an exact case-sensitive provider/model profile. A model profile takes precedence over the global default, which takes precedence over Pi's runtime skill set. **Use inherited defaults** removes the selected override. An empty saved selection intentionally enables no skills.

The selector discovers skills from Pi's standard user and project locations and configured Pi packages. It separates skill names, discovery values, and enabled status into three columns. The selected skill's description appears below the list.

Ordinary search is case-insensitive and fuzzy. Name matches appear before matches requiring discovery/source text, followed by matches requiring descriptions. For example, `research` in a skill name ranks ahead of `research` found only in its source or description. With multiple terms separated by spaces or `/`, all terms must match; terms may span fields. Results that need description text remain last even if another term matches the name. Within each group, closer fuzzy matches appear first. Clearing the search restores the original order.

Four whole-query keywords switch from filtering to sorting. Every row stays visible:

| Search | Rows placed first |
| --- | --- |
| `enabled` | Currently enabled skills |
| `disabled` | Currently disabled skills |
| `auto` | Skills whose Discovery value is exactly `auto` |
| `Pi built-in` | Skills whose Discovery value is exactly `Pi built-in`, if any |

These keywords and Discovery comparisons ignore case, leading/trailing whitespace, and repeated whitespace. Names and descriptions do not affect this ordering. Both the preferred group and the remaining rows keep their original order. If nothing has the requested status or Discovery value, the original list stays visible. Partial keywords and keywords with extra terms use ordinary fuzzy search.

Status sorting updates immediately when you toggle a skill. With `enabled` or `disabled` in search, selection stays on a skill matching that status if one remains; otherwise it follows the toggled skill. Toggling a skill into the searched status also keeps it selected. Searching or sorting does not change statuses or save anything. **Ctrl+A and Ctrl+X affect every skill in sort-only mode.** The footer identifies the sort column and reminds you that bulk actions affect all rows. With ordinary fuzzy search, those shortcuts still affect only matching skills.

The selector keeps saved names that are temporarily unavailable so reinstalling a package does not silently erase a profile.

## Runtime behavior

The extension applies scoped skill choices in TUI mode. It updates the skill list in the system prompt, blocks explicit invocation of disabled skills, and can expand a selected installed skill even when Pi's base settings did not register its native `/skill:name` command.

When Pi starts with `--no-skills` or `-ns`, `/skills` lists only the skills Pi loaded for that session, including explicit `--skill` paths. It does not scan the normal skill locations, so disabling discovery still has its intended effect.

Model changes and session-tree navigation recompute inherited choices immediately. No reload is required after saving. The next prompt applies the selection to both the model's skill list and the current skill list shown in a new HTML export.

A compatible T3 chat launcher applies these same defaults to its Pi session, reading changes before each new prompt and explicit skill invocation. Skill selections stay independent of tool selections. Keeping T3's native tools available does not enable extra skills, create separate T3 skill profiles or automatically hide delegation skills. Session choices come only from the active T3 Pi session branch. Empty selections advertise and allow no skills; inherited runtime choices allow newly loaded skills. Normal discovery restrictions still apply. Installed-skill discovery refreshes at model and session-tree changes, rather than scanning all skill locations on each prompt. Concurrent T3 input and prompt preparation use queued profile reads. A context change is retried once; if it cannot be resolved consistently, that prompt advertises no skills and an explicit skill command asks you to retry instead of silently discarding the input. Other RPC clients, WebUI, print and JSON modes keep their existing behavior. TUI timing stays unchanged.

If an older export lists disabled skills, it may reflect an outdated stored skill list rather than the filtered prompt sent to the model. After updating this extension, run `/reload`, send a message, and export again. Existing export files and earlier transcript entries remain historical snapshots.

## Storage and WebUI compatibility

Global and model selections use the shared resource defaults in `~/.pi/webui/settings.json`. Session selections use `webui-skills-config` entries on the active session branch. WebUI reads and writes the same data, but it does not register the TUI `/skills` command.

The extension preserves unrelated settings and uses the same settings lock protocol as WebUI when writing resource defaults.

## OMP 19.2.1

The OMP command has the same scope, search, toggle, bulk action, save and cancel controls. Changes stay in the draft until `Ctrl+S`. `Escape` goes back; `Ctrl+C` closes the flow. OMP's built-in `/skills` manages the online skill registry and does not open this selector.

OMP supplies the catalog. Local skills, linked package skills, namespaced collisions and manual-only skills retain their native metadata and paths. OMP's native configuration determines which skills load, including `skills.enabled`, source toggles, `skills.customDirectories`, `skills.ignoredSkills`, `skills.includeSkills`, `skills.manualSkills` and `disabledExtensions`. This extension does not scan excluded roots or edit OMP's YAML configuration. A saved name cannot activate a skill absent from the host catalog. Such names remain saved for when the skill becomes available again.

`--no-skills` yields an empty catalog in OMP 19.2.1. The selector does not bypass it. Disabling native skill slash commands with `skills.enableSkillCommands: false` does not hide the loaded catalog from this selector. It does prevent native `/skill:name` expansion. Restore that native setting if you want slash invocation.

Within OMP's interactive terminal, the next prompt advertises only selected, model-invocable skills. Initial and inline `/skill:name` invocations of disabled or unavailable skills are blocked before OMP expands them. The native `read` tool cannot read a disabled skill through `skill://name`, its filesystem path, or references under its directory. Selected skills and their references still use OMP's native reader and containment checks. Manual-only skills remain absent from the prompt list but are explicitly accessible when selected.

These controls are not a filesystem sandbox. Other tools, shell commands, independent sessions and OMP subagents retain their own host permissions. Previously delivered skill instructions and historical transcript entries are not removed. The native registry and autocomplete may still list a loaded skill disabled by a resource profile. Enforcement occurs when you invoke or read it.

OMP RPC, ACP, print and JSON modes do not apply these profiles. Pi's existing T3 ownership rules do not opt OMP into profile enforcement. Profile reads and the loaded catalog refresh when you open the OMP selector, before a prompt, explicit skill invocation or skill read, and when the session changes. These operations use the current model profile, including after a model switch. A failed profile read retains the last valid policy for the same session, branch, working directory and model. If no matching policy exists, skill instructions and explicit access fail closed until the settings can be read again.

OMP uses the same shared Pi/WebUI defaults file and session choices as described above. `PI_WEBUI_SETTINGS_FILE` overrides the defaults file path. OMP's native configuration stays in its own agent/project configuration; no JSON-to-YAML migration occurs. To roll back, unlink or disable this extension and restart the host. Native discovery resumes without rewriting or deleting saved resource defaults.

## Troubleshooting

- **OMP opens registry help for `/skills`.** Use `/firstpick-skills`.
- **A skill is missing in OMP.** Check native discovery settings and package links, then restart or use OMP's native reload controls. Saving an unavailable name does not load it.
- **A selected skill has no slash command.** Enable OMP's `skills.enableSkillCommands` and reload. Its `skill://` resource can still be readable.
- **Defaults cannot be read.** Repair the shared JSON settings file or point `PI_WEBUI_SETTINGS_FILE` at a writable, valid settings file. The error notification identifies the read failure.
- **Pi choices changed after saving in OMP.** Both use shared defaults intentionally. Start OMP with a separate `PI_WEBUI_SETTINGS_FILE` to keep them independent.
