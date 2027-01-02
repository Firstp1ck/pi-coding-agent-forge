# Development guide: Prompt Rail

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

Without both variables only the worker tests run. To live-link the checkout, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## How it is built

| Part | Where | What |
| --- | --- | --- |
| `Prompts` | `own.ts`, `worker.ts`, session worker | live state `prompts`: `[{ entry, title, answer }]`, oldest first, for whoever has Read on the session's agents |
| Following | `follow.ts` | reads a conversation's history once, then follows its commits |
| Folding | `prompts.ts` | pure: one entry into the list, and the plain text of an answer |
| Markup | `transcript.ts` | finds the chat's list on the page and says what is being read |
| Rail and card | `rail.tsx`, `rail.module.css` | the lines, the current one, the keyboard, the card |
| Mount | `web.tsx` | a side entry with `opens: "open"`, for its `commands` alone |

**Why the list is made on the worker.** The page gets raw entries at most 100 at a time. For a long session it would read megabytes of tool output to find a few prompts.

**Following.** `observeCommits` attaches before the history is read, and what arrives meanwhile is kept. After the last page, kept entries newer than the last one read are added. So an entry stored in between is there once. Durable doesn't promise an order for the entries of one commit, so they are sorted by id. A change is told as a splice of the list's end, never per token. One local object per conversation does this for all readers, because Chord makes a remote object per person.

**Mount.** Pi mounts a side entry's `commands` in each session's frame, for readers who may not send too. A composer part would be missing for them. The `commands` exist for the main conversation alone, so a subagent's tab has no rail. The rail is a portal into the box of the chat's list, found from a marker in the frame. Every session's main conversation has the same key, so the whole document is never searched.

**Room.** The list's box is an inline-size container. Its column is at most 52rem wide and centred, and the rail is 2rem wide. From 57rem it stands clear of the column with a scroll bar's width to spare. That is a container query, and no script measures it. The rail is no larger than its lines, because a wheel turned over it doesn't scroll the chat.

**Jumping.** A line is always a `TranscriptEntryLink`. Setting the scroll position directly looks the same until an answer streams: the list takes a small foreign scroll for a layout's and goes back to its end. `data-pi-roam-reactivate` makes the same address work again after the reader scrolled away.

**The rail's own scrolling.** The rail scrolls to the current line when that line changes, and never under the pointer. A press, a wheel turn or an arrow key in it ends that until the next change. During a jump Pi's layout moves the rail for a few frames while the current line is still the old one, and a pointer near its edge is then off it without having moved. So `:hover` alone can't tell that the person is still there.

**The card and Escape.** The pointer opens the card with the focus elsewhere, so its Escape is heard on the window, last of all. Whatever is in front of the card takes the key first, by stopping it (Base UI's popups do) or with `preventDefault`. Base UI's own Escape for the tooltip is turned off, because it can't tell. The message field is the exception: it would stop the run before the window hears the key. There the key is marked as taken on its way down, unless the field has a list of suggestions open. With the focus in the rail the card takes the key at once: nothing is in front of it then, and the tooltip of the button the focus came from can still be open and would stop the key. A popup that closes on Escape but does neither can't be noticed, and the card closes with it.

**The card and the pointer.** Its distance from the rail is padding of its positioner, so the pointer never crosses a gap that is neither. Only a card opened by pointing takes the pointer. The wheel over it is handed to the chat's list as an event and a scroll, because the list undoes a scroll it heard no wheel for while an answer is written.

## Tests

`tests/worker.test.ts` runs the worker part on a real server and store. `tests/page.test.ts` uses a real Pi and headless Chromium. Names that start with a letter and a number name the plan's check they prove (A1 to A6, B1 to B11).

`tests/seed/` is a small plugin that appends entries to a session, so a long history needs no runs. `tests/history.ts` makes the entries as Pi writes them. For a slow answer, `tests/world.ts` copies Pi's own test provider and gives it a speed. It stops with a message if that provider changes.

To run the tests against Pi Roam 1.10.0, copy the package without `node_modules` and `dev/pi-roam` into a scratch folder, and put a copy of that version's `node_modules` in the package. All checks passed there and with 1.12.0 for version 0.1.0.

## What it costs

`tests/measure.ts` prints the numbers. Nothing fails on them, because they vary with the machine:

```sh
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium node --import @earendil-works/pi-roam/v1/testing/register tests/measure.ts
```

On a desktop PC with Pi Roam 1.12.0, a session of 5,000 entries with 500 prompts and 2,000 tool results of 10 KB each:

| Measured | Result |
| --- | --- |
| First read of the history, worker restarted, files in the system's cache | 24 to 28 ms in five rounds |
| Scrolling 40 pixels a frame for 300 frames, without the plugin | 2.69 ms of main-thread work a frame, 0.31 ms of it script |
| The same with 500 lines on the rail | 2.95 ms, 0.41 ms of it script. Frames came every 16.7 ms in both, 99% within 16.8 ms |

## Upgrading Pi Roam

Most of it uses documented extension points. It also relies on these, which Pi's docs don't promise. Run the tests after an upgrade.

| What | Where | If it goes |
| --- | --- | --- |
| `data-transcript`, `data-transcript-scroller` and `data-selectable` in the chat's markup, and the scroller's parent as its positioned box | `transcript.ts` | no rail, no error |
| `data-scroll-anchor="entry:<id>"` on each row, the rows being direct children of the list | `transcript.ts` | the last prompt is always the current one |
| `data-reversed` on a scroller that stands on its end | `transcript.ts` | a wrong current line in browsers without scroll anchoring |
| The box as the nearest inline-size container, its column at most 52rem wide | `rail.module.css` | no rail, or one too near the text |
| `data-composer` on the message field's panel, and `aria-controls` on the field while its suggestions are open | `transcript.ts` | Escape on a card stops the run, or leaves the suggestions open |
| A `wheel` event on the scroller marking the next scroll as the reader's | `transcript.ts` | a wheel turn over the card is undone while an answer is written |
| `commands` drawn inside the session's frame | `rail.tsx` | no rail |

The design follows T3 Code's. No source or images of it are included.
