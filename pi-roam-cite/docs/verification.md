# Verification

Checked on 2026-12-29 with Pi Roam 1.10.0, Node 26.15.1, TypeScript 6.0.3 and Chromium 159 on Arch Linux. All data was made up and every answer came from Pi's scripted test provider. No model ran, and the live Pi was not changed.

## Local setup

`@earendil-works/pi-roam` 1.10.0 is not on npm, so the checks used the installed copy, linked into the ignored `node_modules/`. `MODULES` is the `node_modules` folder that holds the running Pi Roam:

```sh
mkdir -p node_modules/@earendil-works node_modules/@types
ln -s "$MODULES"/@earendil-works/{pi-roam,elanor-react} node_modules/@earendil-works/
ln -s "$MODULES"/{react,react-dom} node_modules/
ln -s "$MODULES"/@types/{node,react,react-dom} node_modules/@types/
```

The plugin itself needs none of these links. A copy without them loaded.

## Results

| Check | Result |
| --- | --- |
| `tsc -p .` | passed |
| `pi-roam plugin check .` | exit 0, no findings |
| `npm test`'s command with the two browser variables, the machine in German (`de_CH`), on the final code | 58 passed, 0 failed, 0 skipped |
| The same with `LANG`, `LC_ALL` and `LANGUAGE` in English, on the final code | 58 passed, 0 failed, 0 skipped |
| `npm run screenshots`'s command | wrote the 12 images below, looked at (before the last three fixes, which change nothing in them) |
| Added to a running throwaway Pi, off and on again with a page open (before the changes after the review) | the draft's chip turned into its words and back, no toolbar while off, a side chat opened after it |

An earlier English run timed out in one test: the tenth citation wrapped the composer onto a second line, the transcript moved, and the test's mouse missed the words. The tests now wait until the words stand still. That test then passed five times more on its own.

`tests/citation.test.ts` and `tests/side-chat.test.ts` run without a browser, `tests/page.test.ts` in Chromium. They cover:

- **The selection:** a drag, a double and a triple click, the keyboard, code and lists as copied. A formula once, as its TeX, also from within one formula to within another. A path's chip as the file's full path. The page and the selection are the same after it was read. Where something takes the copy and gives no text, the selection's own text, a formula still once. The toolbar comes only after the mouse is let go. It goes with a press elsewhere, a scroll, Escape, the selection and a fold closed over it, and follows a scroll the transcript makes by itself. None over two answers, in one's own message or in the composer. With two conversations on the page only the one with the selection reads its text. Too long and too many are said, a file still uploading counted.
- **The keyboard:** Tab, the arrows and Escape in the toolbar, and the focus back in the composer.
- **The comment:** Enter, Shift+Enter, Escape and Cancel. A press on the page or in the composer, the focus moving to another control, another chip's pencil, Back and leaving for Home drop it, and nothing was written that undo or redo would bring back. A comment too long to save is dropped the same way, and can't be saved or sent. Nor can a new one once a file dropped while it was open made the twentieth mention; one already in the draft can. A wheel, the transcript's own scroll and another tab in front keep it, with the focus back in it after. For the tab, the test turns its stand-in for a focused window off, so the browser itself takes the focus and gives it back.
- **Send:** Ctrl+Enter with the keys held sends one message with the whole draft.
- **The chip:** edited in place among text, a mention of `@pi` and a second citation of the same words. The other chips, the text and the caret stay, and undo and redo take one step each. Edited while a file uploads. Kept over a reload. One that changed or left the draft while its comment was open is let be: nothing is written or sent, and the comment stays with a message.
- **The agent's side:** the exact text and comment, escaped, and cut within a mention's share of a message. The citation's name in the message holds no `<`, `>` or control characters. The scripted model got the citation once.
- **The sent chip:** the whole text and comment on a press, after a reload too.
- **The side chat:** the citation in its composer, nothing sent, the main conversation and its draft unchanged, also after an answer there and after a worker restart. Before the turn under way when the agent works, empty in its first turn, with the answer when only tasks after it still run (that state written, read and taken back in one commit). A side chat whose draft is full already gets the citation once there is room. Free names when several are asked for at once, a failed registration not listed and said at the selection.
- **Its model and tools:** the model and thinking level each request really ran on, after the source's had changed since its last answer. The tools it can really call, after the source's were narrowed since. Refused where a narrowing the settings don't know of would be lost: put away without tools, and once restored it can call only what Pi gives every subagent. The same where the page goes away right after the registration.
- **Who may open one:** an Editor. A Participant's page has no button and isn't given the call. A page that still holds the call after the role was lowered is refused by the worker. So are the session's own agents, server code, an outsider, an unknown conversation and one that is gone from the session's store.
- **German**, and a **phone** of 390 × 844 with touch.

Checked against the code before the review's changes: a side chat of a conversation whose own model had been cleared ran on the old model, and a filter narrowed directly in Durable was lost. A filter narrowed through Pi's settings was kept already.

The tests of the last three fixes (a refused side chat restored, the mentions counted anew, a copy taken without text) each failed on the code before them.

## Screenshots

`docs/screenshots/`, each in `-light` and `-dark`: `toolbar`, `comment`, `edit` (the pencil's popover), `sent` (a sent citation pressed), `side-chat`. In dark alone: `phone-toolbar`, `phone-comment`.

## Not checked

- A real phone. Headless Chromium makes no selection at a long press, so the test selects the word by script while the finger is down. Android's and iOS's own selection menu, handles and keyboard were not seen.
- Firefox, Safari and the native desktop and mobile apps
- an input method's composition, right-to-left languages, forced colours, large text and a screen reader
- a selection of text in a tool's card (by the same rule as one's own message: only text in an answer counts)
- another window of the desktop in front, rather than another tab
- one conversation shown in two views at once: the test changes the draft under the open comment instead
- the main agent writing to a side chat, whose answer Pi reports back to it (read in Pi's code)
- an answer that is still being written, cited while its words change
- a real model's reaction to the citation and to the side chat's instruction
- Biome, which is not installed here
