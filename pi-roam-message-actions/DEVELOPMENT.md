# Development guide: Message Actions

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

Without both variables only the tests without a browser run.

**Tests that type into a terminal run only in a sandbox**, and are skipped otherwise:

```sh
CHROMIUM_BIN=/usr/bin/chromium npm run test:terminal
```

A shell in a test is a real login shell, and what it starts is real too: `read -r line` once opened windows on a desktop. [`dev/pi-roam/sandbox.sh`](../dev/pi-roam/sandbox.sh) uses bubblewrap to take away the display, the session bus, the network and your files, and ends every process with the test. It needs Linux. Don't work around the skip. To live-link the checkout, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## How it is built

| Part | Where | What |
| --- | --- | --- |
| `Rewind` | `rewind.ts`, session worker | `look` (the message and the newest entry), `files` (whether they can go back), `rewind` |
| `Forks` | `server.ts`, server | makes the new session as the person who asks, then copies the history as the server |
| `History` | `history.ts`, session worker | reads and appends entries, for the server alone |
| Snapshots | `snapshots.ts`, `files.ts`, `scripts.ts` | hooks on each model request and run end, shell scripts run through Pi's execution environment |
| Run button | `run-buttons.tsx`, `offer-run.tsx`, `commands.ts` | finds the shell blocks in the answer's Markdown with the page's own parser (`@earendil-works/elanor-markdown/core`, a host package), as the page draws a block without its language. Blocks that show the same are told apart by their order; if the page draws more or fewer of them, none of those gets a button |
| `Runs`, `Shell` | `run-server.ts`, `shell.ts`, `terminal.ts` | the server checks the person's Use of the machine, the session's worker opens the terminal |
| Fork button | `foot.tsx` | replaces the `AnswerFoot` token and hands `BuiltIn` one more button |
| Skill card | `skill-chips.tsx`, `skills.ts` | hears presses on skill chips in the view; the `Skills` object on the session worker finds the file |
| Copy, pencil and dialog | `view-part.tsx`, `copy-message.tsx`, `edit-dialog.tsx` | a composer part in slot `below`, with a portal into each person's message |

**Rewind.** One Durable commit checks that the conversation is idle and ends where the dialog saw it end. It forks at the entry before the message as an ownerless conversation. A first message gets an empty conversation. The fork takes the current `AgentDoc`. Then `AgentKind.setMain` makes it the main one, as Pi's `target-api.md`, "Who is main", describes for an edit and resend. Files go back before the commit, and are put back again if the conversation didn't move.

**Copy.** The words come from the message's entry, read through Pi's `AgentConversation.entries` on the press. The page's own text isn't enough: Pi draws a quote without its Markdown and cuts it. `said.ts` takes the words out of the entry, for a rewind too. The clipboard gets a promise within the press, because Safari refuses a write that starts after a call. In a test, press Copy with the mouse: a scripted `click()` is no user gesture, and Chromium refuses it.

**Skills.** Pi's prompt plugin registers the skill's mention type, and a second registration of it would be reported, so the card listens for presses on its chips instead. The description is the `hint` of the type's own `source` from `MentionTypes`, which also works on a start screen. The path is what the type's expander in `MentionExpanders` answers as its `path` attribute. Pi's `SkillsList` has both, but it is internal and changed between 1.10.0 and 1.12.0.

**The message on its way.** The new main conversation has a new composer, and the old one may be gone before the call answers. So `draft.ts` keeps the message and the composer's draft in the browser before the call, and the composer of the conversation that this rewind made takes them, after a page load too.

- **Which conversation:** the page gives each rewind an id. The worker writes it into a Durable document of the fork, in the commit that makes the fork, and `madeBy` answers it. There is one record per id, so two tabs that press at once keep both drafts until the worker has decided. A record goes once its rewind can't happen any more: another conversation is the main one, or the old one has a newer message.
- **Which tab:** the tab that asks holds a Web Lock on its record until its new composer has the draft, or until the page goes. Any other tab waits for the lock, then reads browser storage again, so it finds the record gone. The composer stores the draft before the record is removed. Without HTTPS or `localhost` there are no Web Locks, and the first tab to read the record takes it.
- **A refusal** takes the record back. A failure that doesn't say whether the chat was rewound, such as a lost connection, leaves it.
- **Storage:** the record is plain `localStorage`, against Pi's rule that browser state is a page slot. A slot makes room in a full storage by evicting other records, the person's saved drafts among them, and it doesn't show a tab what another tab changed. If there is no room, the record lasts as long as the page and nothing else is touched.

**Run.** Pi has no public way to open a terminal with a command, so `terminal.ts` mirrors the contract its own agent tools use. Pi binds a contract only when it is the same to the last field. The mirror is the same in 1.10.0 and 1.12.0. When it isn't any more, the call times out with a message. Overview has the same `terminal.ts`; change both.

**Fork.** Pi has no fork of a whole session, so entries are replayed. `copy.ts` leaves `pi.system` entries behind, because the new session's agent writes its own prompt before its first request. It also gives `head` and `edits` their new ids.

## What was taken from T3 Code and Pi Web UI

- T3 Code: the two buttons, the dialog's words and choices, and that files go back only in a separate worktree. No source or images of it are included.
- Pi Web UI (`lib/server/session-rewind.mjs`, `lib/rewind-checkpoints.mjs`): refusing when the conversation moved on, a state token between check and revert, a backup before each revert with an undo, refs under `refs/worktree/`, keeping what was ignored, and refusing when another session used the worktree. This plugin uses Git's own two-tree merge instead of Web UI's file writer. It therefore doesn't restore permissions beyond the executable bit, and Git's line-ending and filter settings apply.

## Upgrading Pi Roam

Most of it uses documented extension points. It also relies on these, which Pi's docs don't promise. Run the tests after an upgrade.

| What | Where | If it goes |
| --- | --- | --- |
| `data-attach-drop`, `data-transcript-user="own"` and `"person"`, and `data-scroll-anchor="entry:<id>"` in the transcript's markup | `views.ts`, `message-actions.module.css` | no buttons |
| `TerminalTools` in Pi's `plugins/terminals/own.ts` | `terminal.ts` | Run says that the terminals don't answer |
| `[data-code-snippet]` with a `button[data-copy-state]` | `views.ts` | no Run button |
| `data-mention-type` on a chip, `data-mention-copy` around a sent one, `data-chip-id` and `data-selected` in the composer | `views.ts`, `message-actions.module.css` | a skill's chip opens nothing |
| The type name `pi.prompt.skill`, its subject `{ name }`, the `hint` of its suggestions and the `path` attribute of its expansion | `skill-chips.tsx`, `skills.ts` | no description, or View instructions finds no file |
| `data-composer-below` | `message-actions.module.css` | a small gap under the composer |
| Chips in a draft are mention chips by `kind: "mention"`, uploads by `kind: "upload"` | `draft.ts` | attachments come back as words |
| Durable's `AgentDoc`, `InboxDoc`, `LiveDoc` and raw `appendEntry` | `rewind.ts`, `history.ts` | rewind or fork fails |

Tests use a scripted provider, not a real model.
