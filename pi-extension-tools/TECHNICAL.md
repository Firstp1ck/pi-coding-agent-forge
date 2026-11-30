# Technical reference: Tools for Pi and OMP

Advanced user setup, configuration, compatibility, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Command

`/tools` in Pi and `/firstpick-tools` in OMP open the scope chooser in the interactive terminal:

1. **Session only**
2. **Global default**
3. **Model default**

Session choices take precedence over an exact case-sensitive provider/model profile. A model profile takes precedence over the global default, which takes precedence over Pi's runtime tool set. **Use inherited defaults** removes the selected override. An empty saved selection intentionally enables no Pi tools. Compatible T3 chat sessions retain T3's own tools, as described below.

The selector separates tool names, discovery values, and enabled status into three columns. Discovery values distinguish Pi built-ins, SDK custom tools, and extension-provided tools. The selected tool's description appears below the list.

Ordinary search is case-insensitive and fuzzy. Name matches appear before matches requiring discovery/source text, followed by matches requiring descriptions. For example, `wiki` in a tool name ranks ahead of `wiki` found only in its source or description. With multiple terms separated by spaces or `/`, all terms must match; terms may span fields. Results that need description text remain last even if another term matches the name. Within each group, closer fuzzy matches appear first. Clearing the search restores the original order.

Five whole-query keywords switch from filtering to sorting. Every row stays visible:

| Search | Rows placed first |
| --- | --- |
| `enabled` | Currently enabled tools |
| `disabled` | Currently disabled tools |
| `auto` | Tools whose Discovery value is exactly `auto` |
| `Pi built-in` | Tools whose Discovery value is exactly `Pi built-in` |
| `OMP built-in` | Tools whose Discovery value is exactly `OMP built-in` |

These keywords and Discovery comparisons ignore case, leading/trailing whitespace, and repeated whitespace. Names and descriptions do not affect this ordering. Both the preferred group and the remaining rows keep their original order. If nothing has the requested status or Discovery value, the original list stays visible. Partial keywords and keywords with extra terms use ordinary fuzzy search.

Status sorting updates immediately when you toggle a tool. With `enabled` or `disabled` in search, selection stays on a tool matching that status if one remains; otherwise it follows the toggled tool. Toggling a tool into the searched status also keeps it selected. Searching or sorting does not change statuses or save anything. **Ctrl+A and Ctrl+X affect every tool in sort-only mode.** The footer identifies the sort column and reminds you that bulk actions affect all rows. With ordinary fuzzy search, those shortcuts still affect only matching tools.

The selector keeps saved names that are temporarily unavailable so reinstalling an extension does not silently erase a profile.

## Runtime behavior

The extension applies scoped tool choices in TUI mode. In Pi, model changes and session-tree navigation recompute inherited choices immediately. In OMP, session navigation recomputes choices, and a changed model takes effect before the next prompt. No reload is required after saving.

The package includes compatibility for legacy T3 RPC chat launches that explicitly load T3's bridge and provide its normal runtime environment. No separate compatibility extension is needed. TUI and helper launches do not enable that compatibility path.

A compatible T3 chat launcher also applies the same defaults to its Pi session. T3 reads changed defaults before each new prompt; an unchanged selection keeps selected tools inactive when their providing extension holds them inactive. Session choices come only from the active T3 Pi session branch. Other RPC clients, WebUI, print and JSON modes keep their existing behavior. TUI timing stays unchanged.

A saved selection limits which Pi tools the model can use, including tools registered later. Excluded tools are removed from model requests and their calls are blocked even if another extension reactivates them. Selected tools can still be held inactive by the extension that provides them. When every scope inherits Pi's runtime default, dynamic tool activation remains unrestricted.

Inside a compatible T3 chat session, T3's native orchestration, preview and other app tools stay available regardless of the saved Pi selection. This includes empty session, model or global selections and tools registered after startup. Native tool discovery follows the same exception. Your saved profiles are not rewritten, skill choices are unchanged, and tools hidden or held inactive by their provider are not forced active. T3 authentication and permission checks still apply. Ordinary Pi TUI sessions do not receive this exception.

The selector shows the scope you are editing. A disabled tool in **Global default** can still be allowed by a higher-priority model or session selection. Save with **Ctrl+S** before testing the change.

To disable ordinary MCP access through these selections, exclude every MCP gateway and direct tool, including `mcp`, `mcpScript`, and any individual server tools. In compatible T3 sessions, use T3's controls for its native tools instead. Disabling only a direct tool does not prevent an enabled gateway from calling the same service. These choices do not unload extensions, stop background work, or disconnect servers. They are not a security sandbox.

If reading defaults fails, Pi reports the error and retains the last successfully applied selection. If no selection has been loaded yet, runtime tools remain unchanged. Fix the settings error before relying on the exclusions.

## Storage and WebUI compatibility

Global and model selections use the shared resource defaults in `~/.pi/webui/settings.json`. Session selections use `webui-tools-config` entries on the active session branch. WebUI reads and writes the same data, but it does not register the TUI `/tools` command.

The extension preserves unrelated settings and uses the same settings lock protocol as WebUI when writing resource defaults.

## OMP compatibility

Verified hosts are Pi 1.6.0 and OMP 19.2.1 on Linux. Install the package through your host's package manager, then start a fresh session. For a local checkout, `omp plugin link /absolute/path/to/pi-extension-tools` creates a user-level link; keep the checkout available. OMP uses its own package entry and `/firstpick-tools`. Its built-in `/tools` remains the host inspector.

OMP 19.2.1 does not notify extensions when the active model changes. The extension applies the new exact model profile before the next prompt. Between changing the model and sending that prompt, OMP's tool inspector may still show the previous selection. Saving a scope applies it immediately. Selected tools held inactive by their provider stay inactive during unchanged prompts.

OMP owns ambient tools and commands such as `report_issue`, `resolve`, `reject` and `propose`. Their availability follows the host's mode and pending work, even when you save an empty selection or disable their rows. These selections cannot turn off OMP's safety or approval behavior. OMP can also present tools through enabled gateways and shell commands; use the host's controls for those paths.

The extension prunes ordinary active tools, blocks excluded direct tool calls, and filters named tool declarations for providers that expose the normal request hook. The loopback OpenAI-compatible provider is verified end to end. OpenAI, Anthropic and Google declaration layouts have focused regression checks. Some OMP provider transports bypass declaration filtering, and custom transports may use other layouts. Those transports retain active-tool and direct-call checks, but late-reactivated tool declarations may remain visible to the model. These choices are not a security sandbox, and trusted extensions can modify a request after this extension's hook.

OMP and Pi deliberately share global/model choices in the Pi/WebUI settings file. OMP does not move them into its own profile settings. Set `PI_WEBUI_SETTINGS_FILE` to an absolute file path before starting either host when you need separate defaults. Session selections remain in the current host's session branch; session files are not exchanged between hosts. Settings writes preserve unrelated data and use the shared lock protocol.

This version requires `@firstpick/pi-utils` 0.3.3 or later.
