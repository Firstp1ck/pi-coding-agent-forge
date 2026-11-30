# Technical reference: BTW for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

Ephemeral side questions and transcript-based status summaries for Pi and OMP.

## What it does

- Adds `/btw <question>` for questions that should not be appended to the main conversation.
- Adds `/btw-status` for a concise summary of the current goal, completed and active work, remaining todos and next step, and blockers or uncertainty.
- Does not expose tools to either side request.
- In the TUI, shows the answer in a centered overlay with scrolling and dismiss keys.
- In Pi Web UI, starts the request in the background and streams into a non-blocking live output card.

## Install

```bash
pi install npm:@firstpick/pi-extension-btw
```

## Hosts and requirements

Verified on Linux with Pi 1.6.0 and OMP 19.2.1. Pi requires Node.js 22.19.0 or newer. Both hosts need a selected model and provider authentication configured through the host. This package has no separate settings, credentials, or persistent side-thread storage. Closing the host discards the side history.

OMP installation uses `omp plugin install npm:@firstpick/pi-extension-btw`. For a local checkout, use `omp plugin link /absolute/path/to/pi-extension-btw`, keep that checkout available, and start a new session. Linking creates a user-level link, including when project scope is requested.

OMP provides its own `/btw`. This package leaves it in place and uses these names:

| Pi | OMP | Purpose |
| --- | --- | --- |
| `/btw <question>` | `/firstpick-btw <question>` | Continuous isolated side conversation |
| `/btw-status` | `/firstpick-btw-status` | Fresh transcript-based status |
| `/btw-transfer` | `/firstpick-btw-transfer` | Explicit context transfer |

The command descriptions below apply to both hosts using their respective names. OMP support covers the native terminal only. Browser integration needs a compatible browser companion and is not verified by Pi Web UI support.

## Commands

### `/btw <question>`

```text
/btw what was the config file name again?
```

The first `/btw` request snapshots the current main-session branch transcript. Later `/btw` requests keep using that snapshot together with the accumulated side questions and answers, forming one continuous side thread for the active Pi session. The side conversation is not automatically appended to the main conversation.

### `/btw-status`

```text
/btw-status
```

`/btw-status` takes no required arguments. It asks the selected model for a concise summary based only on transcript evidence, covering the current goal, completed work, active work, remaining todos and next step, and blockers or uncertainty. Missing or uncertain information should be identified rather than invented.

Every invocation starts a fresh side request and snapshots the current main-session branch transcript at that time. It does not inherit the persistent `/btw` side-thread snapshot or earlier `/btw` turns, and its answer is not appended to the main conversation. Active status requests are aborted when the Pi session shuts down.

Both commands require a selected model and valid provider authentication.

### Explicit transfers

In Pi Web UI, choose **Transfer Context** on the answer card. The existing full or summary transfer selection continues to work.

In OMP, close the overlay, then run `/firstpick-btw-transfer full` to copy the latest completed side question and answer into the main transcript. Use `/firstpick-btw-transfer summary` for a concise summary instead. Summary transfer makes one additional tool-free provider request. A cancelled or failed answer never replaces the latest completed side answer. Status checks do not replace it either.

An idle transfer adds context without starting a model turn. A transfer during an active turn reaches the main agent through its steering queue. Read-only side and status requests never start a main-session turn.

## Display behavior

In Pi TUI, `/btw` and `/btw-status` use the same centered BTW overlay and stream the answer as it is generated. Status requests appear as **Current session, goal, and todo status** under a `/btw session status` title rather than displaying the internal model prompt.

OMP uses a native overlay with the same status label, streaming updates, scrolling, and dismissal behavior.

TUI keys while the overlay is open:

- `↑` / `↓` — scroll
- `PageUp` / `PageDown` — scroll faster
- `Home` / `End` — jump to top/bottom
- `Enter`, `Space`, `Esc`, `Ctrl+C` — close the overlay; if the side request is still running, it is aborted

In Pi Web UI RPC mode, both commands stream into the BTW live output card while the composer remains usable. Status cards, footer text, and transferred status context use the concise display label rather than the internal model prompt. Starting a newer BTW request replaces the active card updates from an older request.

The Web UI card includes **Transfer Context**, which can bring a selected side answer into the main session as steering context. If the main agent is actively running, transferred context is injected after its next action.

Repeated questions submitted from the card stay in the persistent `/btw` side thread for the active Pi session. Concurrent submissions are serialized so each follow-up sees the completed earlier answer. `/btw-status` remains a fresh transcript snapshot on every invocation.

## Privacy and provider usage

`/btw` and `/btw-status` make separate requests to your selected model provider. The request includes main-session transcript context, so do not use these commands when that context should not be sent to the provider. Provider token usage and charges still apply; `/btw-status` may resend the current transcript each time you invoke it.

These requests have no tool access. They cannot inspect files, run commands, or verify state outside the transcript, so a status summary can only report evidence already present in the conversation. Answers remain outside the main transcript unless you explicitly transfer relevant context.

## Troubleshooting

- If OMP opens its own side question, use `/firstpick-btw` for this package.
- If a command is missing after installation or linking, start a new host session and check its extension-loading errors.
- If no model is selected, select one through the host first. Authentication and provider errors come from the selected host registry; configure access there.
- Closing a streaming overlay cancels that request. Ask again to retry; incomplete answers do not enter side history.
- Status reflects only the current active branch. It cannot prove that a command completed or a file exists unless that evidence is in the transcript.
- There is no saved side-thread history to migrate or restore after restart. Explicitly transferred context remains in the main host session under that host's normal persistence rules.

If the first side question fails or is cancelled, retrying uses the current conversation. After an answer completes, follow-ups keep that side thread's original context. Transferred answers retain the model that answered them, even after you select another model.
