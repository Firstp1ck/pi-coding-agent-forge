# GUI workflows: Overview

## Workflows found

- Open and restore the right panel: toggle the panel, pick a surface, hide it and show it again; the view comes back.
- Run a project script: add and save it, then run it; a terminal beside the chat shows its output.
- Commit and push: open the form, type a message and submit; the commit is on the remote.
- Recover from a refused push: submit **Commit and Push** to a remote that refuses, read the card, press **Push**; the saved commit reaches the remote.
- Recover from a remote that moved on: submit **Commit and Push**, read the card, press **Pull** and then **Push**; the remote has both sides' commits.
- Wait for a slow worktree: submit a name, close and reopen the card before Git is done; the same form waits there, then the session works in that worktree.
- Pull: press **Pull** and inspect the folder; the remote's commits are there, or the card names the files that conflict.
- Compare with another branch: open Changes and pick a branch; the pane and the card count against it.
- Change the worktree: open the checkout's menu, name a new worktree and create it; the session works there.
- Correct a worktree name: submit a name Git refuses, change it in the form and submit again; the session works in the new worktree.
- Switch or create a branch: open the branch menu, search, and pick or create one; the card shows it.
- Start a session in a worktree: pick a worktree on the start screen's card and send a message; the session starts there.
- Open a side chat: open the launcher, pick **Side chat** and ask; the answer shows beside and not in the chat.
- Open a side chat on a phone: tap **+**, **Open a surface**, then **Side chat**, and ask; Back returns to the chat.
- Return to the card on a phone: open Changes from the card, then tap the overview's button; the card shows over the chat.
- Customize the card: open its menu to show a block, then reorder blocks by grip or keyboard; both survive a reload.
- Toggle the right panel by key: focus the page outside the message box and press the key twice; the panel hides and shows.
- Run a script by keyboard or voice: tab to its button and press Enter; the button is named by its visible label.
- Preview a local server: open the Browser, enter an address on this device and hide and show the panel; the page shows.
- Hand over failed checks: press **Fix** and review the message box; the task is there and not sent.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Open and restore the right panel | PASS |
| Run a project script | PASS |
| Commit and push | PASS |
| Recover from a refused push | FIXED |
| Recover from a remote that moved on | FIXED |
| Wait for a slow worktree | FIXED |
| Pull | PASS |
| Compare with another branch | PASS |
| Change the worktree | PASS |
| Correct a worktree name | FIXED |
| Switch or create a branch | PASS |
| Start a session in a worktree | PASS |
| Open a side chat | PASS |
| Open a side chat on a phone | FIXED |
| Return to the card on a phone | FIXED |
| Customize the card | FIXED |
| Toggle the right panel by key | PASS |
| Run a script by keyboard or voice | FIXED |
| Preview a local server | PASS |
| Hand over failed checks | PASS |

## Potential workflows

- Create, mark ready or merge a pull request on GitHub, then check its state there.
- Let a model write the commit message of a real repository, then push it.
- Allow usage limits and let an expired sign-in be renewed, then read the numbers.
- Toggle the right panel by key from the message box, once Pi Roam's message box leaves that key alone.
