# Development guide: Thread Sidebar

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

## Needed

No session of Pi's reports `needs-you`: one that waits in a tool call stays `working`. So `NeededShelf` (`src/shelves.ts`) reads the reader's `RequestInbox` at each revision (`src/asked.ts`, shared with the snoozes) and finds the asking sessions in the Selection `Latest`, a page at a time up to `LIST_BUDGET`. The Active and Working shelves still have those rows. The page takes out the ones `NeededShelf` gives it, so a session it doesn't reach is still drawn somewhere. A request counts for the session that raised it; any request type does, so asking plugins need nothing of their own. The tests use the Questionnaire plugin from this repository.

## Unread

`markOf` is Pi's rule and needs a stored `pi.sessions.read-at`, which only a transcript with an answer on screen writes. Until Pi covers a session's first answer itself (ERNDL-1441 in its docs), `InputFeed` version 3 has the workers name who wrote each message, `SettlementStore.wrote` keeps them in the table `writers`, and the `Shelf` of each reader sets their missing marks to 1 (`src/unread.ts`): after the fallback 0, which isn't stored, and before any answer. It runs at every change of the list until the mark is there, so a lost write repairs itself. The mark only rises, so it never undoes what the transcript wrote. An agent's message counts for whoever wrote to the agent's own session. Once Pi does this, `writers`, `src/unread.ts` and the two fields can go.

## Snoozing

- `src/snooze.ts` has the contracts, `src/snoozed.ts` the server side, `src/snooze-times.ts` the menu's and typed times, and `src/snooze.tsx` the button, menu and dialog. The records are a table of `SettlementStore`, so a message, a settle and a snooze are ordered by the same transactions.
- A Selection can't filter by a plugin's own table. The person's mark `firstpick.thread-sidebar.snoozed` finds the sessions, the record decides. The record is written before its mark. A list leaves a session out only with both, so either alone hides nothing. `SnoozedShelf` clears marks without a record.
- Whether a snooze is over is derived in `SnoozedShelf` from its time, the row's attention and `RequestInbox`. A new failure is also written to the record (`failing`), as the row forgets it with the next run. A record that is over stays until `FollowWoken`, which holds the shelf of the whole sidebar for the page's life and follows the address, not the card, says that the reader moved on (`wake` with the snooze's `at`), or until a message ends it. A request counts for the session that raised it, not for its target place.
- Since version 2 of `InputFeed`, reports tell the newest `message` apart. A worker still running version 1 can't, so all its inputs count as messages. The worker reports a placed message by its submission's place, not its entry's, so one that was queued before the snooze stays before it. The submissions are kept in memory from the commits; after a worker restart in between, such a message ends the snooze early. At its start the plugin asks the workers of settled and snoozed sessions that were active since for what they got.

## Colors and font

The roles at the top of `src/sidebar.module.css` are mixed from Pi's design tokens. In dark mode the surface is almost black, in light mode the selected card is white, and the font is Inter, whatever those tokens say. The [Themes](../pi-roam-themes/DEVELOPMENT.md) plugin overrides that through `--firstpick-theme-sidebar`, `--firstpick-theme-sidebar-quiet`, `--firstpick-theme-sidebar-selected` with its `-edge` (light mode only) and `--firstpick-theme-font`. Without them the sidebar has its own look. `src/hover-card.module.css` reads the quiet text and the font too, as it stands outside the sidebar. The test for both plugins together is `pi-roam-themes/tests/sidebar.test.ts`.

## Upgrading Pi Roam

The list, the foot, the lists' data and settling use documented extension points. The styling and the hidden project folders rely on `data-coding-*` markers in the sidebar's markup, which Pi's docs don't promise. The lists also read Pi's own pin mark, `pi.coding.pinned`.

The footer's layers button writes the same host visibility setting as Pi's commands and leaves the plugin's view unchanged. In the flat layout, CSS hides native workspace rows (`data-coding-item-of`) but keeps the root's content items and things group in the Places section. Archive has an independent visibility rule because Pi Roam 1.10 nests it there and newer Pi Roam gives it a separate section. The German browser regression checks that the commands and button reveal real content without remounting the filtered thread list.

Pi has no extension point in the foot either. `src/contract.web.ts` offers one, the registry `FootActions`: `{ part, title, icon, order, run }`, drawn before Home. Usage declares the same registry in its `src/web/foot.ts` instead of depending on this package. Change both, and raise the version when the shape changes; a test there compares them.

Pi has no extension point at the top of the collapsed sidebar. The foot therefore places the expand button through a portal, in an element it adds before `data-coding-compact-top`, and `sidebar.module.css` lines that element up with the open sidebar's button. If Pi drops the marker, the button goes back to the foot. The browser test compares both positions, on the start screen and beside a session's tabs.

Drafts depend on Pi's markup most of all, as Pi has no contract for them. They were made for 1.10.0: `data-composer-field`, `data-message`, `data-coding-start-composer`, `data-coding-session`, `data-coding-view` and the editor's `data-chip-*`, and the address `~new/<place>`. If Pi renames the first four, drafts stop showing and the rest of the sidebar goes on. Run the tests after an upgrade.

Tests use made-up sessions and no live model. The browser tests need both variables above. See the [original verification](docs/verification.md) for earlier upgrade, rollback and browser checks.
