# Technical reference: Usage

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## What is counted

| Program | Where its history is read |
| --- | --- |
| Codex | `~/.codex/sessions` and `archived_sessions`, or the same in `CODEX_HOME` |
| Claude Code | `~/.claude/projects`, or the same in `CLAUDE_CONFIG_DIR` |
| Antigravity | `~/.gemini/antigravity`, `antigravity-cli` and `antigravity-ide` |
| Pi | `~/.pi/agent/sessions`, or `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR` |
| Pi Roam | the sessions of this Pi, and of other Pis in the usual data folder of the same account |

Usage that T3 Code causes through Codex, Claude Code, Antigravity or Pi counts for that program. This includes the Antigravity profiles T3 Code manages and the questions it asks Codex beside a thread.

An answer counts once, also if a resumed or forked session holds a copy of it. Sessions count if they were used within the range. A subagent of Claude Code counts with its session.

History is kept for 92 days, also after the program has deleted it. Claude Code, for example, deletes sessions after 30 days by default. Only what was there at some read can be kept.

**7, 30 and 90 days** are whole days in your browser's time zone, with today as the last. **Past 24h** is the last 24 hours. Times are kept by the quarter hour, so it starts at the quarter hour those 24 hours began in and can count up to 15 minutes more. That quarter hour is the first point of the chart and a row of its own, named by its start and end. The 24 hours after it are named by their start, and the last one is still running.

Not read: histories of other programs, Codex sessions compressed with Zstandard, and sessions a program was told to keep in a folder other than those above.

## When it reads

- **When Pi Roam starts, and when you turn the plugin on,** it reads this device in the background. It runs at low priority and doesn't need an open page. Turning the plugin off ends it.
- **When you open the page,** you see the last numbers at once. If they are more than a minute old, the plugin reads what is new and then updates them.
- **If a read is cut off,** for example by a restart, the next one goes on from what was kept, at most about ten seconds of reading earlier.
- Other machines are read only once you choose them. Limits are asked for only while you look at them.

## How cost is worked out

Prices come from [LiteLLM's public price list](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json). The server loads it at most once a day, at the start or when someone opens the page. The request contains nothing about your usage. Without a network, the last list is used.

- Input, cache reads, cache writes and output each have their own price. One-hour cache writes, long prompts and faster service tiers cost what the list says for them.
- Pi and Pi Roam record a cost with each answer. That cost is used where there is one, and the list only divides it by type. If the list doesn't know the model, the whole cost shows as **Other**.
- Old usage is priced at today's prices, except for costs that Pi and Pi Roam recorded.
- A model that only resellers list has a price if they all ask the same.
- **Cache savings** compares cache reads with the price of uncached input. **(partial)** means that some models have no price for cache reads. Those reads then cost as much as input.

Fees that aren't per token are missing, such as those for web searches. So are taxes and discounts.

## Machines

The page starts with the device Pi Roam runs on. If you may use other machines too, choose one or **All environments** at the top. Your choice is kept in this browser. Pi connects to the machines you choose and, the first time, writes the reader program to its data folder there.

You need **Use** on a machine at the top level of your Pi. Everyone who has it sees the usage of the account that the machine's connection runs as, including Pi Roam sessions of other people on this Pi. They see programs, models and amounts, but no session names or text.

If a machine can't be read, the page names it beside the numbers of the others, also while you try it again.

A subscription that is signed in on several machines shows once under **Limits**. Its history is added up, as each machine has its own. Two machines that share one home folder count twice.

Remote machines need `node` 22.18 or newer on the `PATH` of the connection. This device uses Pi Roam's own Node.js. The plugin is tested on Linux. macOS, Windows and SSH machines are not tested.

## Limits

| Program | What it needs on the machine | Where it is asked |
| --- | --- | --- |
| Codex | a ChatGPT sign-in in `~/.codex/auth.json` | ChatGPT |
| Claude | a subscription sign-in in `~/.claude/.credentials.json` | Anthropic |
| Antigravity | the `agy` command, version 1.5.22 or newer, signed in with Google | Google, through `agy` |
| Google AI | a **Google AI Ultra plan** model provider signed in on this Pi | Google |

- **Show limits** is a choice per person, machine and program. **Stop** takes it back, and deletes the stored numbers once nobody else uses them.
- A sign-in is read for each request and sent from the machine it is on. It isn't stored or shown in the page.
- An expired sign-in of Codex or Claude Code is renewed by its own program, started on that machine: `codex app-server` for some seconds, or `claude auth status`. Neither sends a prompt to a model. On Windows, run the program yourself. The [Overview plugin](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-roam-overview/TECHNICAL.md) does the same, and describes it in full.
- For Claude, the plugin also looks into `~/.claude.json` for the limits Claude Code last read itself.
- If a program can't be asked, the page keeps the last numbers and says from when they are, why, and when it is asked again. While **Limits** is open and in view, the page then asks by itself, within about ten seconds of that time. A limit that has started again since is left out. Numbers and waits outlast a restart of Pi Roam.
- Antigravity doesn't say whose limits it tells. After you sign in there with another account, the page can show the earlier one's until the next answer.
- **Google AI** shows the monthly third-party-app allowance of a **Google AI Ultra plan** provider configured in Pi Roam, separate from Antigravity's limits. You need **Manage** on that provider at Pi to view or enable it. Limits are asked for at most every 2 minutes, or after 10 seconds with the round arrow.
- On macOS, Claude Code keeps its sign-in in the Keychain. The plugin doesn't read it, so Claude's limits don't show there.
- API keys have no such limits.
- Limits are asked for again after a minute at the earliest, Claude's after 5. With the round arrow it is 10 seconds, and a minute for Claude. After a refusal the page waits longer, whatever you press.

The Codex and Claude addresses are the ones their own programs use. They aren't public interfaces and may change without notice.

## Files

On each machine, in `usage` beside Pi's uploads folder (`~/.local/share/pi/usage` on Linux):

- `history.json`: the counts read so far, readable by your account only. About 20 MB for 19 GB of history.
- `scan-….mts`: the reader program. An update of the plugin adds a new one.

You can delete the folder at any time. The next visit reads everything again, but usage that a program has deleted since is then gone for good. Removing the plugin leaves the folder there.

The price list, the choices for **Limits** and the last limits with a scrambled account ID are in Pi's database.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The histories could not be read | Press **Try again**. The reason is in Pi Roam's log. |
| The machine needs Node.js 22.18 or newer | Install it so that `node -v` works in a non-interactive shell on that machine. |
| The price list can't be read | Check that the device Pi Roam runs on can reach `raw.githubusercontent.com`. It is tried again after five minutes. |
| The sign-in expired | Its program couldn't renew it. Start `codex`, `claude` or `agy` on that machine once. |
| No price | The model isn't in the list, which is usual for local models and for some days after a release. |
| Numbers differ from a provider's own page | Providers count in their own time zone, and include use on other machines and in their apps. |
