# GUI workflows: Thread Sidebar

## Workflows found

- Snooze from a card's clock: open the menu, choose "In 1 hour" and unfold Snoozed. The card is there with the time left, also after a reload.
- Snooze from a phone's row sheet: open Actions, choose Snooze… and a time. The row moves to Snoozed, and the keyboard goes on in the open drawer.
- Snooze with the keyboard: open Actions, choose Snooze… with the arrow keys and Enter, then Tab to a time or press Escape. The focus is in the dialog, and Escape gives it back to Actions.
- Change one's mind right after choosing: choose Snooze… or Session details, then at once open another card's menu or another session. Only the last choice shows.
- Wake by hand: unfold Snoozed and choose Wake. The card returns to the list, and the empty shelf goes.
- Snooze for a time of one's own: open Custom…, correct a refused duration and snooze. The session comes back at that time, marked Woke until the reader moves on.
- Edit the snooze times: type a duration in Custom…, open Edit snooze options, add a time and go back. The typed duration is still there, and the menu offers the new time.
- Cancel a snooze: open Custom… for the wrong row and choose Cancel. Nothing is snoozed, and the focus returns to the row.
- Settle and reopen: settle a pinned session, unfold Settled and reopen it. It returns to the top with its pin.
- Try to settle a session that waits for an answer: open Actions, read why it can't be settled and dismiss the question. The session leaves Needed.
- Archive a settled session: archive it, turn on Show Archive and restore it. It is under Settled again.
- Resume a draft: type a new message, open another thread and choose the Draft card. The text is there, and clearing it takes the card away.
- Filter by project: choose a project in the sidebar's options, then press the filter's chip. The list narrows and is whole again. The chip's name says the project it shows.
- Switch to project folders: choose them in the sidebar's options, then return to the thread list. The project filter is kept.
- Read a session's details: rest on a card or focus it, then press Escape. The details show and close, and the focus stays.
- Read details from the menu: open Actions, choose Session details with the keyboard and press Escape. The focus goes to the details and back to Actions.
- Browse a long list on a phone: swipe to the end and choose Show more. Further cards appear below.
- Answer a question: open the card under Needed and send an answer. The session returns to its place.
- Work as a Viewer: snooze a session and wake it. Both work, and Settle isn't offered.
- Reach the cards as a Viewer of one project: open the sidebar's options and choose the project. Its cards show in place of the folders.
- Show and hide Pi's things: press the layers icon, then collapse and reopen the sidebar. The thread list stays as it was.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Snooze from a card's clock | FIXED |
| Snooze from a phone's row sheet | FIXED |
| Snooze with the keyboard | FIXED |
| Change one's mind right after choosing | FIXED |
| Wake by hand | PASS |
| Snooze for a time of one's own | FIXED |
| Edit the snooze times | FIXED |
| Cancel a snooze | PASS |
| Settle and reopen | PASS |
| Try to settle a session that waits for an answer | PASS |
| Archive a settled session | PASS |
| Resume a draft | PASS |
| Filter by project | FIXED |
| Switch to project folders | PASS |
| Read a session's details | PASS |
| Read details from the menu | FIXED |
| Browse a long list on a phone | PASS |
| Answer a question | PASS |
| Work as a Viewer | PASS |
| Reach the cards as a Viewer of one project | PASS |
| Show and hide Pi's things | PASS |

## Potential workflows

- Snooze or settle while offline, then reconnect.
- Snooze a session in one tab and wake it in another.
- Snooze across a change of the clock or the time zone.
- Use the thread list on a real phone with a screen reader or voice control.
- Settle a session as an Editor while a Viewer has it open.
