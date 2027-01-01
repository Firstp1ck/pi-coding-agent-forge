# Prompt Rail for Pi Roam

- **Status:** In progress
- **Package:** `pi-roam-prompt-rail/` (new), `@firstpick/pi-roam-prompt-rail`, plugin id `firstpick.prompt-rail`, version 0.1.0
- **Branch:** `feat/roam-prompt-rail`

## Problem and result

In a long Coding session you can only find an earlier prompt by scrolling. T3 Code solves this with a small column of short
lines at the left edge of the chat, one per prompt. This plugin brings that to Pi Roam.

Checkable statement: in a session with more prompts than the page has loaded, the rail shows one line per prompt a person
sent; pointing at a line shows the prompt and the start of its answer; clicking it brings that prompt into view.

## Decided

Owner:

1. New package, not part of Message Actions.
2. Only messages people sent.
3. Hidden when there is no free room beside the text.

Council, round 1 (GPT Astra, Claude Opus, Gemini Neon), checked against the Pi Roam 1.10 and 1.12 sources:

| Question | Decision | Reason |
| --- | --- | --- |
| Which entries are prompts | The harness's own input entries whose author is a person. Not chat-mode messages to other people, not inputs a plugin draws (a widget's send) | Those are no prompts somebody typed to the agent |
| Which answer the card shows | The last finished answer (assistant message with `stopReason: "stop"` and text) before the next person's prompt. Any other input also ends the prompt's turn, including one a plugin draws for a person (a widget's send), which adds no line; only inputs from this session's own agents (`subagent`, `conversation`) don't | The first text is often only "I'll look at…"; an answer to somebody else's message isn't this prompt's |
| No finished answer yet, or a stopped run | The card shows the prompt alone | Nothing is invented |
| Where the list is made | On the session's worker, as live state of one remote object | The page gets raw entries at most 100 at a time, about 1 MB a page |
| Mount | A `sidePart` with `opens: "open"` whose `commands` component draws the rail, as Overview does | A composer part is missing for readers who may not send |
| Jump | Always `TranscriptEntryLink`, its anchor with `data-pi-roam-reactivate=""` | While an answer streams, the list pins a foreign scroll back to its end. The attribute makes a second click on the same line work without another Back step |
| Back steps | One per jump to another prompt | Back then returns to where you were reading |
| Subagents' tabs | No rail | The `commands` mount covers the main conversation. Listed as a limitation |
| Many prompts | The rail scrolls inside a maximum height | Thinner lines couldn't be hit |

## Design

**Worker (`src/worker.ts`, `src/prompts.ts`, `src/own.ts`)**

- Remote object `prompts`, params `{ session, conversation }`, hosted on the session, admitted with `admitBySessionAccess`.
  State `prompts`: `[{ entry, title, answer | null }]`, oldest first, given by the `read` tick. No methods.
- It follows `SessionHarness`. It attaches `observeCommits` first and keeps what arrives, then reads the history once with
  `conversation.entries({ order: "ascending" })` in pages of 50, then applies kept and later commits in the order they were
  published: this conversation's entries newer than the last entry read, sorted by entry id within each commit (Durable
  leaves their order open). The history already includes what a fork inherits. It attaches again when the harness is replaced, and detaches with its
  last reader. An unknown conversation gives an empty list. The read stops when its context is cancelled.
- One local object per conversation owns the follow, so several readers share one read (remote objects exist per person), as
  `Followed` in Pi's `plugins/sessions/agent-conversation.ts` does.
- The value changes only when a prompt or a finished answer is stored, never per token or tool call.
- One pure function folds an entry into the list. `title`: the first line with text of what was said (`saidParts`), white
  space collapsed, at most 200 characters. `answer`: white space collapsed and plain Markdown marks removed, at most 300 characters.

**Page (`src/web.tsx`, `src/rail.tsx`, `src/transcript.ts`, `src/rail.module.css`, `src/messages.ts`)**

- `src/transcript.ts` is the one file that relies on markup Pi's docs don't promise: `[data-transcript="<conversation>"]`,
  `[data-transcript-scroller]`, `[data-selectable]`, `data-scroll-anchor="entry:<id>"`. Without them there is no rail and no
  error. The lookup starts at a marker the `commands` component draws and stays inside that session's frame, never the
  whole document: the main conversation has the same key in every session.
- The rail is portalled into the scroller's parent. That element is positioned and is the inline-size container of the
  chat's column, and Overview doesn't style it.
- Room is CSS alone: `display: none`, and shown from a container width where the rail and its hit area fit left of the
  column's text. No resize code.
- The rail finds its scroller again when the transcript is replaced (loading, moved panes), coalesced to one look per frame.
- Current prompt: a reading line a little below a quarter of the scroller's height, where a jump puts a message. Take the
  last drawn `entry:<id>` row that starts at or above it; the current prompt is the newest one with an id at most that. At
  the end of the chat it is the newest prompt. With no such row above the line, take the first drawn one below it and use
  the newest prompt strictly before it, or the first prompt if there is none: runs and stop marks have no entry of their
  own. Worked out at most once per frame, on scroll, on rows coming or going, and when the list
  changes.
- A line is a link: about 8 px wide and 2 px high in a hit area without gaps, longer when pointed at or focused, brighter when
  current. The rail stands vertically centred at the chat's left edge. It keeps the current line in its own view without
  moving the page or the chat.
- The card uses Elanor's `Tooltip` beside the line (precedent: `pi-roam-thread-sidebar/src/hover-card.tsx`), one for the whole
  rail: the prompt on one bold line with an ellipsis, then at most three muted lines of the answer.
- Keyboard: `<nav>` with a name, one Tab stop, Up, Down, Home and End move, Enter follows the link, Escape closes the card.
  `aria-current` on the current line. The card opens on keyboard focus too. Motion off under `prefers-reduced-motion`.
- Words in English and German, as in the other plugins. Elanor's tokens only.

**Repository**

- `README.md`, `TECHNICAL.md`, `DEVELOPMENT.md` after `AGENTS.md`, screenshots (dark and light) from `tests/screenshots.ts`.
- Root `README.md` catalog, `site/roam.mjs`, `site/related.mjs`, `site/site.test.mjs` as the site's tests require.
- No change in any other package.

## Acceptance checks

Worker tests (`testHarness`):

- **A1** Inputs of a person, another agent, a subagent and a plugin, and a chat-mode message: the list holds the person's
  prompts alone, in order, without the sender block or a mention's expansion.
- **A2** A turn with a note, a tool call and a final text gives the final text. A stopped run gives `null`. A subagent's report
  and a later answer give the later answer. An agent's message from another session
  ends the turn, and so does a widget's send: its answer leaves the earlier prompt's card unchanged.
- **A3** More than 100 entries over several pages: every prompt once, in order, answers paired across pages.
- **A4** A prompt and its answer committed while the history is read appear once; later ones appear live. Two entries of one
  commit, given in reverse, come out in order.
- **A5** After a fork at an earlier entry, the new conversation lists its inherited and own prompts and none of the other branch.
- **A6** A principal without access to the session gets nothing.

Browser tests (`openPage`, desktop wide enough for the rail):

- **B1** With more prompts than drawn messages, the rail has one line per prompt.
- **B2** Clicking the oldest, undrawn prompt brings it into view about a quarter down and marks its line current.
- **B3** After scrolling away, the same line works again and `history.length` stays the same.
- **B4** A jump made while an answer streams stays where it went.
- **B5** A new prompt adds a line; its card gains the answer when the run ends.
- **B6** Pointing at a line lengthens it and shows the card: title on one line, answer on at most three, inside the window.
- **B7** Keyboard: one Tab stop, arrows move, Enter jumps, Escape closes the card; focus isn't lost after a jump.
- **B8** On a phone and in a narrow chat (an open side pane) the rail isn't displayed; where it is displayed, it doesn't
  overlap the text.
- **B9** A viewer, who can't send, sees the rail.
- **B10** Scrolling moves the current mark, also inside a long answer whose prompt isn't drawn.
- **B11** With two sessions' frames on a page, or after switching sessions, a rail shows its own session's prompts.

Measured, not gated: the first read of a session with 5,000 entries (500 prompts, 10 KB tool results), and 500 lines on the
rail while scrolling. The numbers go into `DEVELOPMENT.md`.

Delivery: `npm run check`, all package tests with browser tests on, `node --test site/*.test.mjs`,
`node --test dev/scripts/personal-references.test.mjs`, `git diff --check`, `npm pack --dry-run`. Browser tests once against
Pi Roam 1.10.0 too, since the peer range promises it.

## Council

| Delegate | Round 1 (own proposal) | Round 2 (this plan, before its changes) |
| --- | --- | --- |
| GPT 6.3 Astra | 8/10 | 8.5/10, agree with changes |
| Claude Opus 5.6 | 8/10 | 8.5/10, agree with changes |
| Gemini 4 Neon | 8.5/10 | 8/10, agree with changes |

Every change required in round 2 is in the text above; none conflicted.

## Left out

Settings, a toggle command, search, generated summaries, timestamps, a stored index, touch previews, subagents' tabs.

## Problems

- Pi Roam 1.10.0 is reportedly not on npm, so its browser run needs an installed copy on the machine.
