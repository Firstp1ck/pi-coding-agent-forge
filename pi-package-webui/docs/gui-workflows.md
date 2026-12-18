# Pi Web UI GUI workflows

Use these two journeys to check whether someone can leave work unfinished,
return to it and complete it exactly once. Reuse the IDs below across reviews.
Give a fresh reviewer the setup and goals first so they can choose their own
wrong turns. Add the steps they actually took to the run history.

[Contributor guide](../DEVELOPMENT.md#browser-checks) · [Technical reference](../TECHNICAL.md)

## Set up a disposable project

Use a local Web UI server with [fake Pi](../tests/fixtures/fake-pi.mjs),
isolated settings and session storage, and a fresh browser profile. Start in
Compact with one idle thread. Give the project and each prompt a unique test
marker. Verify that commands and writes stay inside the fixture before testing.

Create two Markdown files in the same project. Give `README.md` the heading
`# Trail guide`, a blank line and `Distance: 4 km`. Give `RIVER.md` the heading
`# River guide`, a blank line and `Distance: 9 km`. End both with a newline.
Reset the project between rounds. Within a round, carry the saved distance
forward from B1 to B2 to B3. Close owned tabs and stop the fixture after
checking the results.

## A · Resume a draft and send it once

[Starting threads](../TECHNICAL.md#starting-threads) explains when a draft
becomes a thread. Use a new draft in the current project for each pass.

1. Choose **New thread**, select the current folder and enter a unique prompt.
2. Leave for another thread without sending. Return through **Draft**.
   Check the folder and text before continuing. The browser saves the draft
   automatically. Use the same browser and address for a reload.
3. Send the intended text. Match the fake Pi prompt to the process started in
   this project. Verify exactly one delivery and no earlier or discarded text.

Use A1 for the ordinary route, A2 for a correction and A3 for an interrupted
return. Check that cancelling a picker or editing a title leaves the message
intact. A reload alone must never send anything.

## B · Edit, preview, save and reopen the right file

Follow the [file viewer guide](../TECHNICAL.md#file-viewer) from an active
thread in the same project. Check the disk contents independently of the UI.

1. Open **Inspector → Project → Files → README.md**. In **Source**, change
   the distance from 4 to 5 km in B1, 5 to 6 in B2 and 6 to 7 in B3.
2. Choose **Preview**. Check the rendered value and verify the previous value
   is still on disk. Keep any unsent chat text in place while switching views.
3. Choose **Save**, close the viewer and reopen the file from **Files**.
   The reopened document and disk must agree. Compare `RIVER.md` byte for
   byte with its starting contents.

Use B1 for the ordinary route, B2 for wrong-file recovery and B3 for an
interruption before saving. A thread may restore its own earlier view.
Select the file again to get a fresh read.

## GUI run history

On 2026-12-18 three reviewers each ran A1–A3 and B1–B3 against Pi Web UI 0.12.2 in
isolated desktop browser sessions. Each round delivered three distinct prompts
once each in the intended project. The three saves produced 5, 6 and 7 km in
order. The river guide stayed at 9 km. These checks cover fake Pi delivery
and local files. Real inference, durable model history and native devices
were outside scope.

### Initial review · `5d98618e`

| Pass | Action and observed result | Status |
| --- | --- | --- |
| A1 | Switched threads, recovered the original draft and sent it once. | PASS |
| A2 | Cleared the draft title in Rename, supplied a valid title and resumed with the prompt intact. | PASS |
| A3 | Returned at 850 × 740 and sent once. Reloading a draft and a live thread retained the active item. | PASS |
| B1 | Saved and reopened 5 km, but opening the viewer squeezed the composer and made More overlap Send at compact widths. | FAIL |
| B2 | Opened the river guide first, returned to the trail guide and reopened the saved 6 km. | PASS |
| B3 | Switched to Activity with an unsaved edit, returned and verified 7 km after saving. | PASS |

### First fresh review · `16e15cd4`

| Pass | Action and observed result | Status |
| --- | --- | --- |
| A1 | Left for Thread 1, resumed via Draft and clicked Send once. | PASS |
| A2 | Mistyped the folder search, pressed Escape, reopened with Enter and recovered multiline text including “Höhenweg” before sending. | PASS |
| A3 | Reloaded at 1112 × 665, switched away and back, then pressed Enter twice. Only one prompt arrived. | PASS |
| B1 | Previewed 5 km, saved, closed and reopened the document at 5 km. | PASS |
| B2 | Left the wrong file, corrected a search with zero matches, pressed Escape to edit the match, saved and reloaded at 6 km. | PASS |
| B3 | At 1112 × 700 a second thread read 6 km while the first retained an unsaved 7 km preview. After Save, reopening in the second thread fetched 7 km. | PASS |

### Second fresh review · `79b8c318`

| Pass | Action and observed result | Status |
| --- | --- | --- |
| A1 | At 1560 × 940, left for Thread 1, resumed the draft and sent once. | PASS |
| A2 | Returned to the draft and corrected “shoe” to “pole” by keyboard. Only the corrected prompt arrived. | PASS |
| A3 | Reloaded at 1110 × 740 while away from the draft. Reopened it, tabbed past attachment and More to Send, and pressed Enter once. | PASS |
| B1 | Preview left disk at 4 km. Save and reopen showed 5 km. | PASS |
| B2 | Switched from the river guide, found “5 km” with Ctrl+F and returned focus with Escape. Keyboard preview, save and close preserved 6 km on reopen. | PASS |
| B3 | Previewed 8 km by mistake, closed and reopened Inspector, then corrected it to 7 km. Disk stayed at 6 km through both previews. Save and reopen showed 7 km. | PASS |

## Regression checks and repairs

Each FAIL was reproduced and fixed by a separate agent. The original finder
then checked the correction. The first three came from the initial GUI review
and its rechecks. The fourth came from the automated Chromium run after the
first fresh review.

| Check | How to repeat it | Original FAIL | Fix and finder recheck |
| --- | --- | --- | --- |
| B1 · Composer | Leave text unsent, open Files at 1152 × 800 and 1200 × 800, open More and press Escape. | The input shrank to about 32 px and Send intercepted clicks on More. | `46f2e7b6` PASS. The viewer stacked below chat, the note remained readable and no prompt was sent. |
| B1a · Search | At 1152 × 720 search Source for “Distance”, advance with Enter, press Escape and select text manually. | The comment bar covered the search match. | `af74688b` PASS on `16e15cd4`. The match stayed visible and manual selection restored the comment controls. |
| B1b · Resize | At 1920 px focus the divider and press End. Narrow to 1440 px, try to grow the pane with ArrowLeft, then widen again. | The divider reported the wrong width and the blocked resize overwrote the saved width. | `16e15cd4` PASS. Reported and rendered widths agreed at 480 px and the saved 960 px returned. The wide recheck used headless Chromium. |
| B4 · Editor position | In a long file select text on line 70. Visit Activity, Settings and another thread's editor, returning after each. | At `16e15cd4` the editor shifted 19 px after Settings and on thread return in eight of eight reproductions. | `79b8c318` PASS. The selection and first fully visible line (48) stayed in place in three finder reruns. |

Use the [layout and search tests](../tests/browser/project-file-composer-layout.spec.mjs)
and [editor continuity tests](../tests/browser/project-file-buffer-integration.spec.mjs)
for the precise automated assertions. Keep future automated results separate
from interactive passes.
