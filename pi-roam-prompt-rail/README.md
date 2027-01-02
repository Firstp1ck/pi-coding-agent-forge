# Prompt Rail

Find an earlier prompt in a long chat without scrolling for it. A small column of short lines at the chat's left edge has one line for each prompt, as in T3 Code.

![A chat in Pi Roam with a column of short lines at its left edge; beside one line a card shows a prompt and the start of its answer](docs/screenshots/rail-dark.png)

## What you can do

- **See every prompt at a glance:** one line per prompt people sent in this chat, from the first one on.
- **Look before you jump:** point at a line to see the prompt and the start of its answer.
- **Go to a prompt:** press its line, and the chat shows that prompt, however far up it is.
- **Know where you are:** the line of the prompt you are reading is brighter than the others.
- **Use the keyboard:** move along the lines with the arrow keys and press Enter to go to one.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-prompt-rail
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Prompt Rail is loaded.

## How to use it

Open a session in Coding. The lines are at the left edge of the chat, the oldest prompt at the top.

1. Point at a line. It gets longer, and a card shows the prompt and the start of its final answer. You can move the pointer onto the card to read it.
2. Press the line to go to that prompt.
3. Press your browser's Back button to return to where you were reading.

![The card beside a line, with the prompt in bold and three lines of its answer](docs/screenshots/card-dark.png)

A new prompt adds its line at once. Its answer appears in the card when the agent is done.

## Before you start

**The lines show only where there is free room beside the text.** In a narrow window, on a phone, or with a wide side pane open, they are hidden. Close the pane or widen the window to get them back.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for what counts as a prompt, which answer the card shows, the keys, and troubleshooting.
