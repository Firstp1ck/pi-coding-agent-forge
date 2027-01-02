# Usage

See what your coding agents used, what it would have cost at API prices, and how much of your subscriptions is left, all on one page in Pi Roam.

![Cost of the last 30 days per program, with a daily chart and totals](docs/screenshots/cost-dark.png)

## What you can do

- See the cost of the last 24 hours, 7, 30 or 90 days, estimated from public token prices.
- See the tokens behind it: input, cache, thinking and output, per program, model and day.
- See what is left of your Codex, Claude, Antigravity and Google AI Ultra plan limits, when each starts again, and whether you use it faster than the time runs.
- Compare programs. The histories of Codex, Claude Code, Antigravity, Pi and Pi Roam on the machine all count.
- Look at one machine or all of them, and at one program or all.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-usage
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID.

Run `pi-roam plugin off firstpick.usage` to turn it off.

## How to use it

1. Press **Usage** below **Search** in the Coding sidebar. With [Thread Sidebar](../pi-roam-thread-sidebar/README.md) 0.6.0 or later, press the three bars at the bottom left instead. From anywhere else, press Cmd+K or Ctrl+K and choose **Open usage**.
2. Pick **Cost**, **Tokens** or **Limits** at the top, and a time range.
3. Move the pointer over the chart for one day's numbers, or switch **Breakdown** to **Day**.
4. Press Escape to go back to where you were.

The plugin reads up to three months of history in the background when Pi Roam starts or when you turn the plugin on. The first time can take a minute. If you open the page before that, it shows how far the reading is. After that only what is new is read, each time you open the page or press the round arrow.

![Tokens of the last 30 days in the light theme](docs/screenshots/tokens-light.png)

### Limits

**Limits** starts empty. Press **Show limits** for each subscription you want to see. The line in a bar marks how much of the time is left: if the colored part ends before the line, you use the limit faster than the time runs.

![Limits left for Codex, Claude and Antigravity](docs/screenshots/limits-dark.png)

## Before you start

- **The cost is an estimate, not a bill.** It is what the same tokens would cost through the API. A subscription costs what it costs.
- **Some models have no known price,** such as ones that run on your own machine. The page says how many tokens the cost leaves out.
- **It reads your agents' history files,** also before you first open the page, and keeps counts, model names, times and scrambled ids. It doesn't keep what was written in them.
- **Limits use the sign-ins of Codex and Claude Code** on the machine, only after you allow it. Each goes only to the company that issued it. When one has expired, its own program renews it, without a request to a model. Antigravity is asked through its own command. For the **Google AI Ultra plan**, Pi uses the provider sign-in you already configured in Pi Roam and sends it to Google alone. The last numbers are stored in Pi Roam's database until you press **Stop**.
- **People who may use a machine see its usage.** That is anyone with **Use** on it at the top of your Pi.
- **Choosing another machine connects to it** and puts a small reader program there. It needs Node.js 22.18 or newer.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for what is counted, how costs are worked out, where files are kept, and troubleshooting.
