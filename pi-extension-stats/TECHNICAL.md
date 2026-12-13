# Technical reference: Stats for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

![Token stats dashboard](https://unpkg.com/@firstpick/pi-extension-stats/images/stats_v0.1.2.png)

## Install

```bash
pi install npm:@firstpick/pi-extension-stats
```

No configuration is required.

## Commands

- `/stats [days|all]` — show daily tokens and cost using the machine's local calendar; the default is 14 days.
- `/stats tokens` — show what is using the current conversation space.
- `/stats-pi` — estimate the size of Pi’s starting instructions, tools, and context.
- `/stats-pi detailed` — include the main sources that contribute to that estimate.
- `/calibrate` — send a probe in the unused current branch, or use an isolated session when conversation context exists.
- `/calibrate current` — use the current branch when it already has a suitable sample.
- `/stats-last [days|all]` — show days with recorded usage.
- `/stats-most-expense [days|all]` — show the most expensive sessions.
- `/stats-model-compare [days|all]` — compare model usage and cost.
- `/stats-cost-trend [days|all]` — show recent spending direction and projections.
- `/stats-cache [days|all]` — show how much previous model input was reused.

## Understanding the prompt estimate

`/stats-pi` estimates the complete starting model input, not only visible prompt text. It includes Pi’s system guidance, active tool descriptions, and request framing.

Pi’s own exported session information is preferred when available. Before a first model response, or when export is unavailable, the command uses a conservative estimate and displays a range.

Calibration compares an estimate with provider-reported usage from a real first response. Runs started by extension-generated custom messages do not train the first-user-prompt estimate. Their recorded usage still counts toward session totals. Provider-reported session usage remains the authoritative value after a model call.

## Cost data and coverage

The extension uses the token counts and cost saved in each Pi session. It does not replace historical costs with current provider rates.

Ollama Cloud costs are estimates based on the rates supplied by the installed provider package when each request ran. Those pinned rates can differ from current Ollama pricing. Subscription credits, peak pricing, and billing adjustments can also make the displayed estimate differ from the amount billed by Ollama.

When an Ollama Cloud message has token usage but a zero or missing recorded cost, the extension treats that message as unpriced. Cost views show `unavailable` instead of `$0.000`, mark aggregate cost as partial, and report the number of unpriced messages. Other providers retain their recorded zero costs because a zero may be valid for local or free models.

## Privacy and limitations

The extension reads local Pi session history for the current workspace. Cost projections use recorded session costs and are not billing guarantees. Cache share describes reused input volume; it is not a request success rate or a guaranteed monetary saving.

## Example

```text
/stats 7
Token usage — last 7 days

May 06  in 18k  out 4k   $0.11
May 07  in 42k  out 9k   $0.29

Total: 60k input, 13k output, $0.40
```

## OMP commands and compatibility

OMP 19.2.1 owns `/stats`. Use `/firstpick-stats [days|all]` for this package, `/firstpick-stats tokens` for current-context estimates, and `/firstpick-stats views` for the chooser. The focused commands above retain their names, including `/stats-pi [detailed]` and `/stats-tokens`. The dashboard supports arrows, Page Up/Down, Home/End, Ctrl+D for prompt details, Ctrl+V for views, and Escape or Ctrl+C to close. Choosing a view opens it immediately; cancelling the chooser changes no state.

OMP estimates use its current native prompt blocks and active tool schemas. Its host-reported current-context occupancy is also an estimate, even before a response. The terminal labels that separately; provider-recorded usage appears in session totals. OMP does not present that occupancy as actual recorded tokens. The display counts blocks independently, lists host-loaded skills present in the native skill list, and identifies context files present in the native prompt. It cannot attribute every character inside a block to an individual resource. It never uses Pi's HTML export with an OMP conversation. Estimates refresh when a command opens, including after a model, branch or session change. No background polling is required.

History comes from the active host's workspace session directory. Daily totals include recorded assistant usage throughout those session files, including other branches that incurred usage. Current-context reconstruction and `/calibrate current` use only the active branch. Changing branches clears pending calibration and closes an open package view.

`/calibrate` uses the current session when its active branch has no conversation context, preserving the selected model and thinking level. Changing the model, thinking level, session name, or extension settings does not require a separate session. Existing user, assistant, shell, or extension messages and conversation summaries require an isolated probe, even if no assistant response has finished. The in-place probe and response remain in the current conversation.

For isolated calibration, your original conversation stays available as a saved session. OMP keeps the selected model; Pi uses its configured session default. In OMP the new session refers back to the source conversation. With `--no-session`, OMP can calibrate an unused session but refuses isolated calibration before changing an existing conversation. A cancelled transition sends no probe. The sample uses recorded first-response input and cache tokens, with a sanity bound; images, custom starts and native revived runs do not train automatic text calibration. A failed sanity check leaves the estimate uncalibrated. The command sends a real request outside fixtures, so normal provider charges apply.

The utility dependency is at least `@firstpick/pi-utils` 0.3.3. That version is currently unpublished; fresh npm installation is not verified. The local source and archive paths are tested separately. Existing Pi storage and browser data remain supported. OMP terminal operation and payload production do not establish browser overlay support: a real Stats browser integration has not been executed. Noninteractive hosts use text notifications for focused commands; the view chooser requires the interactive terminal. RPC, ACP, Windows and macOS operation have not been verified.

OMP defers a background shutdown request while an interactive command is open. Close the Stats panel with Escape or Ctrl+C to let that request finish.
