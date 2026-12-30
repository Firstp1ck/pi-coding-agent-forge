# Development guide: Fork & Edit

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

Without both variables only the tests without a browser run. To live-link the checkout, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## How it is built

| Part | Where | What |
| --- | --- | --- |
| `Rewind` | `rewind.ts`, session worker | `look` (the message and the newest entry), `files` (whether they can go back), `rewind` |
| `Forks` | `server.ts`, server | makes the new session as the person who asks, then copies the history as the server |
| `History` | `history.ts`, session worker | reads and appends entries, for the server alone |
| Snapshots | `snapshots.ts`, `files.ts`, `scripts.ts` | hooks on each model request and run end, shell scripts run through Pi's execution environment |
| Fork button | `foot.tsx` | replaces the `AnswerFoot` token and hands `BuiltIn` one more button |
| Pencil and dialog | `view-part.tsx`, `edit-dialog.tsx` | a composer part in slot `below`, with a portal into each own message |

**Rewind.** One Durable commit checks that the conversation is idle and ends where the dialog saw it end. It forks at the entry before the message as an ownerless conversation. A first message gets an empty conversation. The fork takes the current `AgentDoc`. Then `AgentKind.setMain` makes it the main one, as Pi's `target-api.md`, "Who is main", describes for an edit and resend. Files go back before the commit, and are put back again if the conversation didn't move.

**The message on its way.** The new main conversation has a new composer, and the old one may be gone before the call answers. So `draft.ts` keeps the message in the page before the call, and the new composer takes it as it mounts.

**Fork.** Pi has no fork of a whole session, so entries are replayed. `copy.ts` leaves `pi.system` entries behind, because the new session's agent writes its own prompt before its first request. It also gives `head` and `edits` their new ids.

## What was taken from T3 Code and Pi Web UI

- T3 Code: the two buttons, the dialog's words and choices, and that files go back only in a separate worktree. No source or images of it are included.
- Pi Web UI (`lib/server/session-rewind.mjs`, `lib/rewind-checkpoints.mjs`): refusing when the conversation moved on, a state token between check and revert, a backup before each revert with an undo, refs under `refs/worktree/`, keeping what was ignored, and refusing when another session used the worktree. This plugin uses Git's own two-tree merge instead of Web UI's file writer. It therefore doesn't restore permissions beyond the executable bit, and Git's line-ending and filter settings apply.

## Upgrading Pi Roam

Most of it uses documented extension points. It also relies on these, which Pi's docs don't promise. Run the tests after an upgrade.

| What | Where | If it goes |
| --- | --- | --- |
| `data-attach-drop`, `data-transcript-user="own"` and `data-scroll-anchor="entry:<id>"` in the transcript's markup | `views.ts`, `fork-edit.module.css` | no buttons |
| `data-composer-below` | `fork-edit.module.css` | a small gap under the composer |
| Chips in a draft are mention chips by `kind: "mention"`, uploads by `kind: "upload"` | `draft.ts` | attachments come back as words |
| Durable's `AgentDoc`, `InboxDoc`, `LiveDoc` and raw `appendEntry` | `rewind.ts`, `history.ts` | rewind or fork fails |

Tests use a scripted provider, not a real model.
