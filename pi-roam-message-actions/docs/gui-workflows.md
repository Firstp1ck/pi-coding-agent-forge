# GUI workflows: Message Actions

## Workflows found

- Press Fork under an earlier answer, then go back and forward between both sessions: the fork ends with that answer, and the first session keeps its later turns and its draft.
- Press the pencil under a message, then choose Revert and keep changes: the chat ends before the message, which stands in the composer with its attachments, followed by the earlier draft.
- Open the dialog of Edit from here, then press Cancel or Escape: chat and draft are as they were.
- Press a Revert button in the dialog, then reload the page at once: the message and the earlier draft stand in the composer of the rewound chat.
- Change files in a worktree, open the dialog and press Revert files too: files and staging area are back to before the message, ignored files untouched.
- Change another file while the dialog is open, press Revert files too, read the refusal and press again: the dialog shows the new count before the second press reverts anything.
- Open the dialog in a folder outside Git, read why files can't be reverted, then rewind the chat alone: the chat is rewound and the files stay.
- Press Copy under a message, then paste it: the text is as it was sent, in full.
- Press Run on a shell block, read the terminal, then return to the chat: the block ran once in the shell it is written for.
- Press Run on one of several blocks that show the same text, then read the terminal: a block of another language has no button, and each shell block runs in its own shell.
- Press Run on a script with a here-document, then read the terminal: the whole script ran, and the here-document's text stayed text.
- Insert a skill with @, press its chip and then View instructions: the card shows the description, and the skill's file opens beside the chat.
- Open a session as a participant, then point at messages and answers: Copy is there, Edit, Fork and Run are not.
- Open a session as a viewer, then point at messages and answers: none of the plugin's buttons are there.
- Cite a part of an answer with Cite, then rewind a later message: the citation follows the message in the composer.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Fork from an answer and go between both sessions | PASS |
| Edit a message and keep the files | PASS |
| Cancel Edit from here | PASS |
| Reload the page during a rewind | FIXED |
| Edit a message and revert the files | PASS |
| Change a file behind the dialog, then revert | FIXED |
| Edit a message where files can't be reverted | PASS |
| Copy a message and paste it | PASS |
| Run a shell block in a terminal | PASS |
| Run one of several blocks with the same text | FIXED |
| Run a script with a here-document | FIXED |
| Look up a skill from its chip | PASS |
| Use a session as a participant | PASS |
| Use a session as a viewer | PASS |
| Rewind with a citation in the draft | PASS |

## Potential workflows

- Edit a message while its file changes come from another session in the same worktree, then read why files can't be reverted.
- Fork a private session, then open the fork as another person.
- Run more than eight blocks one after another, then return to the oldest terminal.
